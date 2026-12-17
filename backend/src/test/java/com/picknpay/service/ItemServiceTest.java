package com.picknpay.service;

import com.picknpay.dto.ItemDTO;
import com.picknpay.entity.Category;
import com.picknpay.entity.Item;
import com.picknpay.repository.ItemRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Pageable;

import java.math.BigDecimal;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class ItemServiceTest {

    @Mock
    private ItemRepository itemRepository;

    @InjectMocks
    private ItemService itemService;

    private static Item item(long id, String name, String barcode) {
        Item item = new Item(name, "", new BigDecimal("2.50"), 10, barcode);
        item.setId(id);
        return item;
    }

    @Test
    void blankSearchReturnsNothingWithoutQueryingTheDatabase() {
        assertThat(itemService.searchItemsByName(null)).isEmpty();
        assertThat(itemService.searchItemsByName("")).isEmpty();
        assertThat(itemService.searchItemsByName("   ")).isEmpty();
        verify(itemRepository, never()).searchByNameOrBarcode(anyString(), anyString(), any());
    }

    @Test
    void searchTrimsTextLowerCasesThePatternAndKeepsTheExactBarcode() {
        when(itemRepository.searchByNameOrBarcode(anyString(), anyString(), any())).thenReturn(List.of());

        itemService.searchItemsByName("  Lost MARY  ");

        verify(itemRepository).searchByNameOrBarcode(eq("lost mary"), eq("Lost MARY"), any());
    }

    @Test
    void searchAsksForAtMostTheLimit() {
        when(itemRepository.searchByNameOrBarcode(anyString(), anyString(), any())).thenReturn(List.of());
        ArgumentCaptor<Pageable> page = ArgumentCaptor.forClass(Pageable.class);

        itemService.searchItemsByName("vape");

        verify(itemRepository).searchByNameOrBarcode(anyString(), anyString(), page.capture());
        assertThat(page.getValue().getPageNumber()).isZero();
        assertThat(page.getValue().getPageSize()).isEqualTo(ItemService.SEARCH_LIMIT);
    }

    @Test
    void searchEscapesLikeWildcards() {
        when(itemRepository.searchByNameOrBarcode(anyString(), anyString(), any())).thenReturn(List.of());

        itemService.searchItemsByName("100%_off\\");

        verify(itemRepository).searchByNameOrBarcode(eq("100\\%\\_off\\\\"), eq("100%_off\\"), any());
    }

    @Test
    void searchMapsItemsToDtosInRepositoryOrder() {
        Item first = item(1, "Lost Mary Pineapple", "6932570153715");
        Category vapes = new Category("Disposable Vapes", "");
        vapes.setId(8L);
        first.setCategory(vapes);
        Item second = item(2, "Elf Bar Lemon", null);
        when(itemRepository.searchByNameOrBarcode(anyString(), anyString(), any())).thenReturn(List.of(first, second));

        List<ItemDTO> result = itemService.searchItemsByName("a");

        assertThat(result).extracting(ItemDTO::getName).containsExactly("Lost Mary Pineapple", "Elf Bar Lemon");
        assertThat(result.get(0).getCategoryName()).isEqualTo("Disposable Vapes");
        assertThat(result.get(0).getBarcode()).isEqualTo("6932570153715");
        assertThat(result.get(1).getCategoryId()).isNull();
    }

    @Test
    void barcodeLookupReturnsTheItemOrEmpty() {
        when(itemRepository.findByBarcode("5000112637922")).thenReturn(Optional.of(item(5, "Coca Cola 500ml", "5000112637922")));
        when(itemRepository.findByBarcode("000")).thenReturn(Optional.empty());

        assertThat(itemService.getItemByBarcode("5000112637922")).map(ItemDTO::getName).contains("Coca Cola 500ml");
        assertThat(itemService.getItemByBarcode("000")).isEmpty();
    }

    @Test
    void escapeLikeLeavesOrdinaryTextAlone() {
        assertThat(ItemService.escapeLike("elf bar 600")).isEqualTo("elf bar 600");
    }
}
