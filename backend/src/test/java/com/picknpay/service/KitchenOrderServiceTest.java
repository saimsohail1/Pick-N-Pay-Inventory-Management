package com.picknpay.service;

import com.picknpay.dto.KitchenOrderDTO;
import com.picknpay.dto.KitchenOrderItemDTO;
import com.picknpay.dto.KitchenOrderPayDTO;
import com.picknpay.dto.SaleDTO;
import com.picknpay.entity.KitchenOrderDiscardAction;
import com.picknpay.entity.KitchenOrderDiscardLog;
import com.picknpay.entity.KitchenOrder;
import com.picknpay.entity.KitchenOrderItem;
import com.picknpay.entity.KitchenOrderStatus;
import com.picknpay.entity.KitchenOrderType;
import com.picknpay.entity.PaymentMethod;
import com.picknpay.repository.KitchenOrderDiscardLogRepository;
import com.picknpay.repository.ItemRepository;
import com.picknpay.repository.KitchenOrderRepository;
import com.picknpay.repository.OrderTicketCounterRepository;
import com.picknpay.repository.UserRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.Mockito.lenient;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class KitchenOrderServiceTest {

    @Mock
    private KitchenOrderRepository kitchenOrderRepository;

    @Mock
    private ItemRepository itemRepository;

    @Mock
    private UserRepository userRepository;

    @Mock
    private OrderTicketCounterRepository orderTicketCounterRepository;

    @Mock
    private SaleService saleService;

    @Mock
    private KitchenOrderDiscardLogRepository kitchenOrderDiscardLogRepository;

    @Mock
    private ObjectMapper objectMapper;

    @InjectMocks
    private KitchenOrderService kitchenOrderService;

    @BeforeEach
    void stubSave() {
        lenient().when(kitchenOrderRepository.save(any(KitchenOrder.class))).thenAnswer(invocation -> {
            KitchenOrder order = invocation.getArgument(0);
            if (order.getId() == null) {
                order.setId(11L);
            }
            return order;
        });
        try {
            lenient().when(objectMapper.writeValueAsString(any())).thenReturn("{}");
        } catch (JsonProcessingException e) {
            throw new RuntimeException(e);
        }
    }

    @Test
    void createAssignsDisplayNumberFromCounter() {
        when(orderTicketCounterRepository.allocateNext(LocalDate.now())).thenReturn(14);

        KitchenOrderDTO created = kitchenOrderService.create(newOrder("Chicken Burger", "4.99"));

        assertEquals(14, created.getDisplayOrderNo());
        assertEquals(KitchenOrderStatus.PREPARING, created.getStatus());
        assertEquals(new BigDecimal("4.99"), created.getTotalAmount());
        verify(orderTicketCounterRepository).allocateNext(LocalDate.now());
    }

    @Test
    void payRejectsAlreadyPaidOrder() {
        KitchenOrder paid = openOrder(8, KitchenOrderStatus.PAID);
        when(kitchenOrderRepository.lockById(8L)).thenReturn(Optional.of(paid));

        KitchenOrderPayDTO pay = new KitchenOrderPayDTO();
        pay.setPaymentMethod(PaymentMethod.CASH);

        RuntimeException error = assertThrows(RuntimeException.class, () -> kitchenOrderService.pay(8L, pay));
        assertEquals("This order is already paid", error.getMessage());
        verify(saleService, never()).createSale(any());
    }

    @Test
    void payConvertsUnpaidOrderToSale() {
        KitchenOrder open = openOrder(3, KitchenOrderStatus.PREPARING);
        when(kitchenOrderRepository.lockById(3L)).thenReturn(Optional.of(open));
        SaleDTO sale = new SaleDTO();
        sale.setId(99L);
        sale.setDisplayOrderNo(3);
        when(saleService.createSale(any(SaleDTO.class))).thenReturn(sale);

        KitchenOrderPayDTO pay = new KitchenOrderPayDTO();
        pay.setPaymentMethod(PaymentMethod.CARD);

        SaleDTO result = kitchenOrderService.pay(3L, pay);

        assertEquals(99L, result.getId());
        assertEquals(KitchenOrderStatus.PAID, open.getStatus());
        assertEquals(99L, open.getSaleId());
        ArgumentCaptor<SaleDTO> captor = ArgumentCaptor.forClass(SaleDTO.class);
        verify(saleService).createSale(captor.capture());
        assertEquals(3, captor.getValue().getDisplayOrderNo());
        assertEquals(PaymentMethod.CARD, captor.getValue().getPaymentMethod());
    }

    @Test
    void deleteRemovesUnpaidOrder() {
        KitchenOrder open = openOrder(4, KitchenOrderStatus.PREPARING);
        when(kitchenOrderRepository.lockById(4L)).thenReturn(Optional.of(open));

        kitchenOrderService.deleteUnpaid(4L, KitchenOrderDiscardAction.DELETE, 12L);

        ArgumentCaptor<KitchenOrderDiscardLog> logCaptor = ArgumentCaptor.forClass(KitchenOrderDiscardLog.class);
        verify(kitchenOrderDiscardLogRepository).save(logCaptor.capture());
        KitchenOrderDiscardLog log = logCaptor.getValue();
        assertEquals(4L, log.getKitchenOrderId());
        assertEquals(KitchenOrderDiscardAction.DELETE, log.getActionType());
        assertEquals(KitchenOrderType.TAKEAWAY, log.getOrderType());
        assertEquals(12L, log.getPerformedByUserId());
        assertEquals(new BigDecimal("4.99"), log.getTotalAmount());
        assertEquals(1, log.getItemCount());
        assertTrue(log.getOrderSnapshotJson() != null && !log.getOrderSnapshotJson().isBlank());
        verify(kitchenOrderRepository).delete(open);
    }

    @Test
    void deleteRejectsPaidOrder() {
        KitchenOrder paid = openOrder(4, KitchenOrderStatus.PAID);
        when(kitchenOrderRepository.lockById(4L)).thenReturn(Optional.of(paid));

        RuntimeException error = assertThrows(RuntimeException.class,
                () -> kitchenOrderService.deleteUnpaid(4L, KitchenOrderDiscardAction.DELETE, null));
        assertEquals("Paid orders cannot be deleted", error.getMessage());
        verify(kitchenOrderDiscardLogRepository, never()).save(any());
        verify(kitchenOrderRepository, never()).delete(any());
    }

    @Test
    void clearUnpaidByTypeRecordsAndDeletesAllMatchingOrders() {
        KitchenOrder first = openOrder(1, KitchenOrderStatus.PREPARING);
        first.setOrderType(KitchenOrderType.EAT_IN);
        KitchenOrder second = openOrder(2, KitchenOrderStatus.READY);
        second.setOrderType(KitchenOrderType.EAT_IN);
        when(kitchenOrderRepository.findByOrderTypeAndStatusNotOrderByCreatedAtAscDisplayOrderNoAsc(
                KitchenOrderType.EAT_IN, KitchenOrderStatus.PAID))
                .thenReturn(List.of(first, second));

        int cleared = kitchenOrderService.clearUnpaidByType(KitchenOrderType.EAT_IN, 7L);

        assertEquals(2, cleared);
        ArgumentCaptor<KitchenOrderDiscardLog> logCaptor = ArgumentCaptor.forClass(KitchenOrderDiscardLog.class);
        verify(kitchenOrderDiscardLogRepository, times(2)).save(logCaptor.capture());
        assertTrue(logCaptor.getAllValues().stream()
                .allMatch(log -> log.getActionType() == KitchenOrderDiscardAction.CLEAR));
        assertTrue(logCaptor.getAllValues().stream()
                .allMatch(log -> log.getOrderType() == KitchenOrderType.EAT_IN));
        assertTrue(logCaptor.getAllValues().stream()
                .allMatch(log -> Long.valueOf(7L).equals(log.getPerformedByUserId())));
        verify(kitchenOrderRepository).deleteAll(List.of(first, second));
    }

    @Test
    void clearUnpaidByTypeReturnsZeroWhenNothingOpen() {
        when(kitchenOrderRepository.findByOrderTypeAndStatusNotOrderByCreatedAtAscDisplayOrderNoAsc(
                KitchenOrderType.TAKEAWAY, KitchenOrderStatus.PAID))
                .thenReturn(List.of());

        int cleared = kitchenOrderService.clearUnpaidByType(KitchenOrderType.TAKEAWAY, null);

        assertEquals(0, cleared);
        verify(kitchenOrderDiscardLogRepository, never()).save(any());
        verify(kitchenOrderRepository, never()).deleteAll(any());
    }

    @Test
    void updateReplacesItemsAndKeepsOrderNumber() {
        KitchenOrder open = openOrder(5, KitchenOrderStatus.PREPARING);
        when(kitchenOrderRepository.lockById(5L)).thenReturn(Optional.of(open));

        KitchenOrderDTO updated = kitchenOrderService.updateUnpaid(5L, newOrder("Coke", "1.50"));

        assertEquals(5, updated.getDisplayOrderNo());
        assertEquals(new BigDecimal("1.50"), updated.getTotalAmount());
        assertEquals(1, updated.getItems().size());
        assertEquals("Coke", updated.getItems().get(0).getItemName());
        verify(orderTicketCounterRepository, never()).allocateNext(any());
    }

    @Test
    void createStillSendsWhenLoggedInUserWasDeleted() {
        when(orderTicketCounterRepository.allocateNext(LocalDate.now())).thenReturn(3);
        when(userRepository.findById(99L)).thenReturn(Optional.empty());

        KitchenOrderDTO dto = newOrder("Chapli Kebab Wrap", "5.99");
        dto.setUserId(99L);

        KitchenOrderDTO created = kitchenOrderService.create(dto);

        assertEquals(3, created.getDisplayOrderNo());
        assertEquals("Chapli Kebab Wrap", created.getItems().get(0).getItemName());
    }

    @Test
    void updateKeepsLineWhenCatalogueItemWasRemoved() {
        KitchenOrder open = openOrder(5, KitchenOrderStatus.PREPARING);
        when(kitchenOrderRepository.lockById(5L)).thenReturn(Optional.of(open));
        when(itemRepository.findById(999L)).thenReturn(Optional.empty());

        KitchenOrderDTO dto = newOrder("Deleted pizza", "9.99");
        dto.getItems().get(0).setItemId(999L);

        KitchenOrderDTO updated = kitchenOrderService.updateUnpaid(5L, dto);

        assertEquals("Deleted pizza", updated.getItems().get(0).getItemName());
        assertEquals(new BigDecimal("9.99"), updated.getTotalAmount());
    }

    @Test
    void updateRejectsPaidOrder() {
        KitchenOrder paid = openOrder(5, KitchenOrderStatus.PAID);
        when(kitchenOrderRepository.lockById(5L)).thenReturn(Optional.of(paid));

        RuntimeException error = assertThrows(RuntimeException.class,
                () -> kitchenOrderService.updateUnpaid(5L, newOrder("Coke", "1.50")));
        assertEquals("Paid orders cannot be edited", error.getMessage());
    }

    @Test
    void createEatInDoesNotRequireTable() {
        when(orderTicketCounterRepository.allocateNext(LocalDate.now())).thenReturn(3);

        KitchenOrderDTO dto = newOrder("Chapli Kebab", "9.99");
        dto.setOrderType(KitchenOrderType.EAT_IN);
        dto.setTableNumber(null);

        KitchenOrderDTO created = kitchenOrderService.create(dto);

        assertEquals(KitchenOrderType.EAT_IN, created.getOrderType());
        assertNull(created.getTableNumber());
        verify(kitchenOrderRepository, never()).existsByTableNumberAndOrderTypeAndStatusNot(
                anyInt(), any(), any());
    }

    @Test
    void createEatInIgnoresProvidedTableNumber() {
        when(orderTicketCounterRepository.allocateNext(LocalDate.now())).thenReturn(4);

        KitchenOrderDTO dto = newOrder("Chapli Kebab", "9.99");
        dto.setOrderType(KitchenOrderType.EAT_IN);
        dto.setTableNumber(7);

        KitchenOrderDTO created = kitchenOrderService.create(dto);

        assertEquals(KitchenOrderType.EAT_IN, created.getOrderType());
        assertNull(created.getTableNumber());
    }

    @Test
    void createTakeawayStoresTakeawayWithoutTable() {
        when(orderTicketCounterRepository.allocateNext(LocalDate.now())).thenReturn(5);

        KitchenOrderDTO dto = newOrder("Mixed Platter", "29.99");
        dto.setOrderType(KitchenOrderType.TAKEAWAY);

        KitchenOrderDTO created = kitchenOrderService.create(dto);

        assertEquals(KitchenOrderType.TAKEAWAY, created.getOrderType());
        assertNull(created.getTableNumber());
    }

    @Test
    void createDefaultsMissingOrderTypeToTakeaway() {
        when(orderTicketCounterRepository.allocateNext(LocalDate.now())).thenReturn(6);

        KitchenOrderDTO created = kitchenOrderService.create(newOrder("Coke", "1.50"));

        assertEquals(KitchenOrderType.TAKEAWAY, created.getOrderType());
        assertNull(created.getTableNumber());
    }

    @Test
    void listOpenKeepsSendOrder() {
        KitchenOrder first = openOrder(1, KitchenOrderStatus.PREPARING);
        first.setCreatedAt(LocalDateTime.of(2026, 10, 24, 12, 0));
        KitchenOrder second = openOrder(2, KitchenOrderStatus.READY);
        second.setCreatedAt(LocalDateTime.of(2026, 10, 24, 12, 5));
        when(kitchenOrderRepository.findByStatusNotOrderByCreatedAtAscDisplayOrderNoAsc(KitchenOrderStatus.PAID))
                .thenReturn(List.of(first, second));

        List<KitchenOrderDTO> open = kitchenOrderService.listOpen();

        assertEquals(List.of(1, 2), open.stream().map(KitchenOrderDTO::getDisplayOrderNo).toList());
    }

    private KitchenOrderDTO newOrder(String name, String price) {
        KitchenOrderItemDTO line = new KitchenOrderItemDTO();
        line.setQuantity(1);
        line.setUnitPrice(new BigDecimal(price));
        line.setTotalPrice(new BigDecimal(price));
        line.setItemName(name);
        line.setVatRate(new BigDecimal("9.00"));

        KitchenOrderDTO dto = new KitchenOrderDTO();
        dto.setItems(List.of(line));
        return dto;
    }

    private KitchenOrder openOrder(int displayNo, KitchenOrderStatus status) {
        KitchenOrder order = new KitchenOrder();
        order.setId((long) displayNo);
        order.setDisplayOrderNo(displayNo);
        order.setStatus(status);
        order.setOrderType(KitchenOrderType.TAKEAWAY);
        order.setTotalAmount(new BigDecimal("4.99"));
        order.setCreatedAt(LocalDateTime.now());

        KitchenOrderItem line = new KitchenOrderItem();
        line.setKitchenOrder(order);
        line.setQuantity(1);
        line.setUnitPrice(new BigDecimal("4.99"));
        line.setTotalPrice(new BigDecimal("4.99"));
        line.setItemName("Test Item");
        line.setVatRate(new BigDecimal("9.00"));
        order.getItems().add(line);
        return order;
    }
}
