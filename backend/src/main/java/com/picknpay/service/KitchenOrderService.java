package com.picknpay.service;

import com.picknpay.dto.KitchenOrderDTO;
import com.picknpay.dto.KitchenOrderDiscardLogDTO;
import com.picknpay.dto.KitchenOrderItemDTO;
import com.picknpay.dto.KitchenOrderPayDTO;
import com.picknpay.dto.SaleDTO;
import com.picknpay.dto.SaleItemDTO;
import com.picknpay.entity.KitchenOrderDiscardAction;
import com.picknpay.entity.KitchenOrderDiscardLog;
import com.picknpay.entity.KitchenOrder;
import com.picknpay.entity.KitchenOrderItem;
import com.picknpay.entity.KitchenOrderStatus;
import com.picknpay.entity.KitchenOrderType;
import com.picknpay.repository.KitchenOrderDiscardLogRepository;
import com.picknpay.repository.ItemRepository;
import com.picknpay.repository.KitchenOrderRepository;
import com.picknpay.repository.OrderTicketCounterRepository;
import com.picknpay.repository.UserRepository;
import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.Collectors;

@Service
@Transactional
public class KitchenOrderService {

    @Autowired
    private KitchenOrderRepository kitchenOrderRepository;

    @Autowired
    private ItemRepository itemRepository;

    @Autowired
    private UserRepository userRepository;

    @Autowired
    private OrderTicketCounterRepository orderTicketCounterRepository;

    @Autowired
    private SaleService saleService;

    @Autowired
    private KitchenOrderDiscardLogRepository kitchenOrderDiscardLogRepository;

    @Autowired
    private ObjectMapper objectMapper;

    public KitchenOrderDTO create(KitchenOrderDTO dto) {
        KitchenOrder order = new KitchenOrder();
        order.setCreatedAt(LocalDateTime.now());
        order.setStatus(KitchenOrderStatus.PREPARING);
        applyServiceType(order, dto);
        order.setDisplayOrderNo(orderTicketCounterRepository.allocateNext(LocalDate.now()));

        if (dto.getUserId() != null) {
            userRepository.findById(dto.getUserId()).ifPresent(order::setUser);
        }

        applyItems(order, dto);
        return toDto(kitchenOrderRepository.save(order));
    }

    public KitchenOrderDTO updateUnpaid(Long id, KitchenOrderDTO dto) {
        KitchenOrder order = kitchenOrderRepository.lockById(id)
                .orElseThrow(() -> new RuntimeException("Kitchen order not found: " + id));
        if (order.getStatus() == KitchenOrderStatus.PAID) {
            throw new RuntimeException("Paid orders cannot be edited");
        }
        if (dto.getItems() == null || dto.getItems().isEmpty()) {
            throw new RuntimeException("Add items before updating the order");
        }
        order.getItems().clear();
        applyItems(order, dto);
        return toDto(kitchenOrderRepository.save(order));
    }

    public List<KitchenOrderDTO> listByStatus(KitchenOrderStatus status) {
        return kitchenOrderRepository.findByStatusOrderByCreatedAtAsc(status).stream()
                .map(this::toDto)
                .collect(Collectors.toList());
    }

    public List<KitchenOrderDTO> listOpen() {
        return kitchenOrderRepository.findByStatusNotOrderByCreatedAtAscDisplayOrderNoAsc(KitchenOrderStatus.PAID)
                .stream().map(this::toDto).collect(Collectors.toList());
    }

    public long countByStatus(KitchenOrderStatus status) {
        return kitchenOrderRepository.countByStatus(status);
    }

    public long countOpen() {
        return kitchenOrderRepository.countByStatusNot(KitchenOrderStatus.PAID);
    }

    public KitchenOrderDTO markPrepared(Long id) {
        KitchenOrder order = kitchenOrderRepository.findById(id)
                .orElseThrow(() -> new RuntimeException("Kitchen order not found: " + id));
        if (order.getStatus() != KitchenOrderStatus.PREPARING) {
            throw new RuntimeException("Only preparing orders can be marked prepared");
        }
        order.setStatus(KitchenOrderStatus.READY);
        order.setPreparedAt(LocalDateTime.now());
        return toDto(kitchenOrderRepository.save(order));
    }

    public SaleDTO pay(Long id, KitchenOrderPayDTO payDto) {
        KitchenOrder order = kitchenOrderRepository.lockById(id)
                .orElseThrow(() -> new RuntimeException("Kitchen order not found: " + id));
        if (order.getStatus() == KitchenOrderStatus.PAID) {
            throw new RuntimeException("This order is already paid");
        }

        Long userId = payDto.getUserId() != null ? payDto.getUserId()
                : (order.getUser() != null ? order.getUser().getId() : null);
        if (userId != null && userRepository.findById(userId).isEmpty()) {
            userId = null;
        }

        SaleDTO saleDto = new SaleDTO();
        saleDto.setPaymentMethod(payDto.getPaymentMethod());
        saleDto.setPaymentSplits(payDto.getPaymentSplits());
        saleDto.setUserId(userId);
        saleDto.setDisplayOrderNo(order.getDisplayOrderNo());
        saleDto.setTotalAmount(order.getTotalAmount());
        saleDto.setSaleItems(order.getItems().stream().map(this::toSaleItemDto).collect(Collectors.toList()));

        SaleDTO saved = saleService.createSale(saleDto);
        order.setStatus(KitchenOrderStatus.PAID);
        order.setPaidAt(LocalDateTime.now());
        order.setSaleId(saved.getId());
        kitchenOrderRepository.save(order);
        return saved;
    }

    public void deleteUnpaid(Long id, KitchenOrderDiscardAction actionType, Long performedByUserId) {
        KitchenOrder order = kitchenOrderRepository.lockById(id)
                .orElseThrow(() -> new RuntimeException("Kitchen order not found: " + id));
        if (order.getStatus() == KitchenOrderStatus.PAID) {
            throw new RuntimeException("Paid orders cannot be deleted");
        }
        recordDiscard(order, actionType != null ? actionType : KitchenOrderDiscardAction.DELETE, performedByUserId);
        kitchenOrderRepository.delete(order);
    }

    public int clearUnpaidByType(KitchenOrderType orderType, Long performedByUserId) {
        List<KitchenOrder> orders = kitchenOrderRepository.findByOrderTypeAndStatusNotOrderByCreatedAtAscDisplayOrderNoAsc(
                orderType, KitchenOrderStatus.PAID);
        if (orders.isEmpty()) {
            return 0;
        }
        orders.forEach(order -> recordDiscard(order, KitchenOrderDiscardAction.CLEAR, performedByUserId));
        kitchenOrderRepository.deleteAll(orders);
        return orders.size();
    }

    public List<KitchenOrderDiscardLogDTO> listDiscarded(LocalDateTime startDate, LocalDateTime endDate, Long performedByUserId) {
        List<KitchenOrderDiscardLog> logs;
        if (performedByUserId != null) {
            logs = kitchenOrderDiscardLogRepository.findByPerformedByUserIdAndDiscardedAtBetweenOrderByDiscardedAtDesc(
                    performedByUserId, startDate, endDate);
        } else {
            logs = kitchenOrderDiscardLogRepository.findByDiscardedAtBetweenOrderByDiscardedAtDesc(startDate, endDate);
        }
        return logs.stream().map(this::toDiscardDto).collect(Collectors.toList());
    }

    private void recordDiscard(KitchenOrder order, KitchenOrderDiscardAction actionType, Long performedByUserId) {
        KitchenOrderDiscardLog log = new KitchenOrderDiscardLog();
        log.setKitchenOrderId(order.getId());
        log.setDisplayOrderNo(order.getDisplayOrderNo());
        log.setActionType(actionType);
        log.setOrderType(order.getOrderType() != null ? order.getOrderType() : KitchenOrderType.TAKEAWAY);
        log.setTotalAmount(order.getTotalAmount() != null ? order.getTotalAmount() : BigDecimal.ZERO);
        log.setItemCount(order.getItems() != null ? order.getItems().stream().mapToInt(KitchenOrderItem::getQuantity).sum() : 0);
        log.setPerformedByUserId(performedByUserId);
        log.setDiscardedAt(LocalDateTime.now());
        log.setOrderSnapshotJson(buildSnapshot(order));
        kitchenOrderDiscardLogRepository.save(log);
    }

    private String buildSnapshot(KitchenOrder order) {
        Map<String, Object> snapshot = new HashMap<>();
        snapshot.put("kitchenOrderId", order.getId());
        snapshot.put("displayOrderNo", order.getDisplayOrderNo());
        snapshot.put("orderType", order.getOrderType() != null ? order.getOrderType().name() : KitchenOrderType.TAKEAWAY.name());
        snapshot.put("totalAmount", order.getTotalAmount());
        snapshot.put("createdAt", order.getCreatedAt());
        snapshot.put("items", order.getItems().stream().map(line -> {
            Map<String, Object> item = new HashMap<>();
            item.put("itemId", line.getItem() != null ? line.getItem().getId() : null);
            item.put("itemName", line.getItemName());
            item.put("itemBarcode", line.getItemBarcode());
            item.put("quantity", line.getQuantity());
            item.put("unitPrice", line.getUnitPrice());
            item.put("totalPrice", line.getTotalPrice());
            item.put("vatRate", line.getVatRate());
            return item;
        }).collect(Collectors.toList()));
        try {
            return objectMapper.writeValueAsString(snapshot);
        } catch (JsonProcessingException e) {
            return "{\"error\":\"snapshot_serialize_failed\"}";
        }
    }

    private KitchenOrderDiscardLogDTO toDiscardDto(KitchenOrderDiscardLog log) {
        KitchenOrderDiscardLogDTO dto = new KitchenOrderDiscardLogDTO();
        dto.setId(log.getId());
        dto.setKitchenOrderId(log.getKitchenOrderId());
        dto.setDisplayOrderNo(log.getDisplayOrderNo());
        dto.setActionType(log.getActionType());
        dto.setOrderType(log.getOrderType());
        dto.setTotalAmount(log.getTotalAmount());
        dto.setItemCount(log.getItemCount());
        dto.setPerformedByUserId(log.getPerformedByUserId());
        dto.setOrderSnapshotJson(log.getOrderSnapshotJson());
        dto.setDiscardedAt(log.getDiscardedAt());
        return dto;
    }

    private void applyItems(KitchenOrder order, KitchenOrderDTO dto) {
        BigDecimal total = BigDecimal.ZERO;
        for (KitchenOrderItemDTO itemDto : dto.getItems()) {
            KitchenOrderItem line = new KitchenOrderItem();
            line.setKitchenOrder(order);
            line.setQuantity(itemDto.getQuantity());
            line.setUnitPrice(itemDto.getUnitPrice());
            line.setTotalPrice(itemDto.getTotalPrice());
            String name = itemDto.getItemName();
            line.setItemName(name != null && !name.isBlank() ? name : "Item");
            line.setItemBarcode(itemDto.getItemBarcode());
            line.setVatRate(itemDto.getVatRate());

            if (itemDto.getItemId() != null) {
                itemRepository.findById(itemDto.getItemId()).ifPresent(item -> {
                    line.setItem(item);
                    if (itemDto.getItemName() == null) {
                        line.setItemName(item.getName());
                    }
                    if (itemDto.getItemBarcode() == null) {
                        line.setItemBarcode(item.getBarcode());
                    }
                    if (itemDto.getVatRate() == null) {
                        line.setVatRate(item.getVatRate());
                    }
                });
            }

            order.getItems().add(line);
            total = total.add(itemDto.getTotalPrice());
        }
        order.setTotalAmount(total);
    }

    private SaleItemDTO toSaleItemDto(KitchenOrderItem line) {
        SaleItemDTO dto = new SaleItemDTO();
        dto.setItemId(line.getItem() != null ? line.getItem().getId() : null);
        dto.setQuantity(line.getQuantity());
        dto.setUnitPrice(line.getUnitPrice());
        dto.setTotalPrice(line.getTotalPrice());
        dto.setItemName(line.getItemName());
        dto.setItemBarcode(line.getItemBarcode());
        dto.setVatRate(line.getVatRate());
        return dto;
    }

    private KitchenOrderDTO toDto(KitchenOrder order) {
        KitchenOrderDTO dto = new KitchenOrderDTO();
        dto.setId(order.getId());
        dto.setDisplayOrderNo(order.getDisplayOrderNo());
        dto.setStatus(order.getStatus());
        dto.setTotalAmount(order.getTotalAmount());
        dto.setUserId(order.getUser() != null ? order.getUser().getId() : null);
        dto.setCreatedAt(order.getCreatedAt());
        dto.setPreparedAt(order.getPreparedAt());
        dto.setSaleId(order.getSaleId());
        dto.setOrderType(order.getOrderType() != null ? order.getOrderType() : KitchenOrderType.TAKEAWAY);
        dto.setTableNumber(order.getTableNumber());
        dto.setItems(order.getItems().stream().map(this::toItemDto).collect(Collectors.toList()));
        return dto;
    }

    private void applyServiceType(KitchenOrder order, KitchenOrderDTO dto) {
        KitchenOrderType type = dto.getOrderType() != null ? dto.getOrderType() : KitchenOrderType.TAKEAWAY;
        order.setOrderType(type);
        // Table numbers are optional for eat-in; takeaway never has a table.
        order.setTableNumber(null);
    }

    private KitchenOrderItemDTO toItemDto(KitchenOrderItem line) {
        KitchenOrderItemDTO dto = new KitchenOrderItemDTO();
        dto.setId(line.getId());
        dto.setItemId(line.getItem() != null ? line.getItem().getId() : null);
        dto.setQuantity(line.getQuantity());
        dto.setUnitPrice(line.getUnitPrice());
        dto.setTotalPrice(line.getTotalPrice());
        dto.setItemName(line.getItemName());
        dto.setItemBarcode(line.getItemBarcode());
        dto.setVatRate(line.getVatRate());
        return dto;
    }
}
