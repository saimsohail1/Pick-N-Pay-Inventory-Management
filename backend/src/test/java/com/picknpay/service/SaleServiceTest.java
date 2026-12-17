package com.picknpay.service;

import com.picknpay.dto.SaleDTO;
import com.picknpay.dto.SaleItemDTO;
import com.picknpay.dto.SalePaymentDTO;
import com.picknpay.entity.Item;
import com.picknpay.entity.PaymentMethod;
import com.picknpay.entity.Sale;
import com.picknpay.repository.ItemRepository;
import com.picknpay.repository.SaleItemRepository;
import com.picknpay.repository.SaleRepository;
import com.picknpay.repository.UserRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.ArrayList;
import java.util.List;
import java.util.Optional;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SaleServiceTest {

    @Mock private SaleRepository saleRepository;
    @Mock private ItemRepository itemRepository;
    @Mock private UserRepository userRepository;
    @Mock private SaleItemRepository saleItemRepository;

    @InjectMocks
    private SaleService saleService;

    private static Item stocked(long id, String name, int stock) {
        Item item = new Item(name, "", new BigDecimal("5.00"), stock, "BC" + id);
        item.setId(id);
        return item;
    }

    private static SaleItemDTO line(Long itemId, int qty, String unit) {
        SaleItemDTO dto = new SaleItemDTO(itemId, qty, new BigDecimal(unit));
        dto.setTotalPrice(new BigDecimal(unit).multiply(BigDecimal.valueOf(qty)));
        dto.setVatRate(new BigDecimal("23.00"));
        return dto;
    }

    private static SaleDTO sale(PaymentMethod method, SaleItemDTO... lines) {
        return new SaleDTO(BigDecimal.ZERO, method, new ArrayList<>(List.of(lines)));
    }

    private void saveReturnsTheSale() {
        lenient().when(saleRepository.save(any(Sale.class))).thenAnswer(inv -> {
            Sale s = inv.getArgument(0);
            s.setId(99L);
            return s;
        });
    }

    @Test
    void sellingAnItemTakesItOutOfStockAndTotalsTheLines() {
        Item vape = stocked(1, "Lost Mary", 10);
        when(itemRepository.findById(1L)).thenReturn(Optional.of(vape));
        saveReturnsTheSale();

        SaleDTO result = saleService.createSale(sale(PaymentMethod.CASH, line(1L, 3, "19.99")));

        assertThat(vape.getStockQuantity()).isEqualTo(7);
        assertThat(result.getTotalAmount()).isEqualByComparingTo("59.97");
        assertThat(result.getPaymentMethod()).isEqualTo(PaymentMethod.CASH);
        verify(itemRepository).save(vape);
    }

    @Test
    void sellingMoreThanIsInStockIsRefused() {
        when(itemRepository.findById(1L)).thenReturn(Optional.of(stocked(1, "Elf Bar", 1)));

        assertThatThrownBy(() -> saleService.createSale(sale(PaymentMethod.CARD, line(1L, 2, "6.00"))))
                .hasMessageContaining("Insufficient stock for item: Elf Bar");
        verify(saleRepository, never()).save(any());
    }

    @Test
    void sellingTheLastOneIsAllowed() {
        Item lastOne = stocked(1, "Elf Bar", 1);
        when(itemRepository.findById(1L)).thenReturn(Optional.of(lastOne));
        saveReturnsTheSale();

        saleService.createSale(sale(PaymentMethod.CARD, line(1L, 1, "6.00")));

        assertThat(lastOne.getStockQuantity()).isZero();
    }

    @Test
    void unknownItemIsRefused() {
        when(itemRepository.findById(42L)).thenReturn(Optional.empty());

        assertThatThrownBy(() -> saleService.createSale(sale(PaymentMethod.CASH, line(42L, 1, "1.00"))))
                .hasMessageContaining("Item not found with ID: 42");
    }

    @Test
    void quickSaleNeedsNoItemOrStock() {
        saveReturnsTheSale();
        SaleItemDTO quick = line(null, 1, "4.00");
        quick.setItemName("Quick Sale (€4.00)");

        SaleDTO result = saleService.createSale(sale(PaymentMethod.CASH, quick));

        assertThat(result.getTotalAmount()).isEqualByComparingTo("4.00");
        verify(itemRepository, never()).findById(any());
    }

    @Test
    void vatIsWorkedOutFromThePriceIncludingVat() {
        Item vape = stocked(1, "Lost Mary", 5);
        when(itemRepository.findById(1L)).thenReturn(Optional.of(vape));
        saveReturnsTheSale();

        SaleDTO result = saleService.createSale(sale(PaymentMethod.CASH, line(1L, 1, "12.30")));

        SaleItemDTO soldLine = result.getSaleItems().get(0);
        assertThat(soldLine.getPriceExcludingVat()).isEqualByComparingTo("10.00");
        assertThat(soldLine.getVatAmount()).isEqualByComparingTo("2.30");
    }

    @Test
    void splitPaymentMustAddUpToTheTotal() {
        Item vape = stocked(1, "Lost Mary", 5);
        when(itemRepository.findById(1L)).thenReturn(Optional.of(vape));
        SaleDTO split = sale(PaymentMethod.SPLIT, line(1L, 1, "20.00"));
        split.setPaymentSplits(List.of(
                new SalePaymentDTO(PaymentMethod.CASH, new BigDecimal("5.00")),
                new SalePaymentDTO(PaymentMethod.CARD, new BigDecimal("10.00"))));

        assertThatThrownBy(() -> saleService.createSale(split))
                .hasMessageContaining("must equal total amount");
        verify(saleRepository, never()).save(any());
    }

    @Test
    void splitPaymentThatAddsUpIsSaved() {
        Item vape = stocked(1, "Lost Mary", 5);
        when(itemRepository.findById(1L)).thenReturn(Optional.of(vape));
        saveReturnsTheSale();
        SaleDTO split = sale(PaymentMethod.SPLIT, line(1L, 1, "20.00"));
        split.setPaymentSplits(List.of(
                new SalePaymentDTO(PaymentMethod.CASH, new BigDecimal("5.00")),
                new SalePaymentDTO(PaymentMethod.CARD, new BigDecimal("15.00"))));

        SaleDTO result = saleService.createSale(split);

        assertThat(result.getPaymentMethod()).isEqualTo(PaymentMethod.SPLIT);
        assertThat(vape.getStockQuantity()).isEqualTo(4);
    }
}
