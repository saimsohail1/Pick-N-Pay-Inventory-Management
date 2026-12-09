package com.picknpay.dto;

import com.picknpay.entity.KitchenOrderDiscardAction;
import com.picknpay.entity.KitchenOrderType;

import java.math.BigDecimal;
import java.time.LocalDateTime;

public class KitchenOrderDiscardLogDTO {

    private Long id;
    private Long kitchenOrderId;
    private Integer displayOrderNo;
    private KitchenOrderDiscardAction actionType;
    private KitchenOrderType orderType;
    private BigDecimal totalAmount;
    private Integer itemCount;
    private Long performedByUserId;
    private String orderSnapshotJson;
    private LocalDateTime discardedAt;

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public Long getKitchenOrderId() {
        return kitchenOrderId;
    }

    public void setKitchenOrderId(Long kitchenOrderId) {
        this.kitchenOrderId = kitchenOrderId;
    }

    public Integer getDisplayOrderNo() {
        return displayOrderNo;
    }

    public void setDisplayOrderNo(Integer displayOrderNo) {
        this.displayOrderNo = displayOrderNo;
    }

    public KitchenOrderDiscardAction getActionType() {
        return actionType;
    }

    public void setActionType(KitchenOrderDiscardAction actionType) {
        this.actionType = actionType;
    }

    public KitchenOrderType getOrderType() {
        return orderType;
    }

    public void setOrderType(KitchenOrderType orderType) {
        this.orderType = orderType;
    }

    public BigDecimal getTotalAmount() {
        return totalAmount;
    }

    public void setTotalAmount(BigDecimal totalAmount) {
        this.totalAmount = totalAmount;
    }

    public Integer getItemCount() {
        return itemCount;
    }

    public void setItemCount(Integer itemCount) {
        this.itemCount = itemCount;
    }

    public Long getPerformedByUserId() {
        return performedByUserId;
    }

    public void setPerformedByUserId(Long performedByUserId) {
        this.performedByUserId = performedByUserId;
    }

    public String getOrderSnapshotJson() {
        return orderSnapshotJson;
    }

    public void setOrderSnapshotJson(String orderSnapshotJson) {
        this.orderSnapshotJson = orderSnapshotJson;
    }

    public LocalDateTime getDiscardedAt() {
        return discardedAt;
    }

    public void setDiscardedAt(LocalDateTime discardedAt) {
        this.discardedAt = discardedAt;
    }
}
