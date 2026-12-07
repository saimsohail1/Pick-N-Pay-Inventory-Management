package com.picknpay.dto;

import com.picknpay.entity.PaymentMethod;

import java.math.BigDecimal;
import java.time.LocalDateTime;

/**
 * Lightweight sale row for list/history endpoints.
 * Omits nested saleItems / paymentSplits so listing a busy day
 * does not hydrate full sale graphs into memory.
 */
public class SaleSummaryDTO {

    private Long id;
    private BigDecimal totalAmount;
    private LocalDateTime saleDate;
    private PaymentMethod paymentMethod;
    private Long userId;
    private String notes;
    private BigDecimal selectedVatRate;

    public SaleSummaryDTO() {}

    public SaleSummaryDTO(Long id,
                          BigDecimal totalAmount,
                          LocalDateTime saleDate,
                          PaymentMethod paymentMethod,
                          Long userId,
                          String notes,
                          BigDecimal selectedVatRate) {
        this.id = id;
        this.totalAmount = totalAmount;
        this.saleDate = saleDate;
        this.paymentMethod = paymentMethod;
        this.userId = userId;
        this.notes = notes;
        this.selectedVatRate = selectedVatRate;
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public BigDecimal getTotalAmount() {
        return totalAmount;
    }

    public void setTotalAmount(BigDecimal totalAmount) {
        this.totalAmount = totalAmount;
    }

    public LocalDateTime getSaleDate() {
        return saleDate;
    }

    public void setSaleDate(LocalDateTime saleDate) {
        this.saleDate = saleDate;
    }

    public PaymentMethod getPaymentMethod() {
        return paymentMethod;
    }

    public void setPaymentMethod(PaymentMethod paymentMethod) {
        this.paymentMethod = paymentMethod;
    }

    public Long getUserId() {
        return userId;
    }

    public void setUserId(Long userId) {
        this.userId = userId;
    }

    public String getNotes() {
        return notes;
    }

    public void setNotes(String notes) {
        this.notes = notes;
    }

    public BigDecimal getSelectedVatRate() {
        return selectedVatRate;
    }

    public void setSelectedVatRate(BigDecimal selectedVatRate) {
        this.selectedVatRate = selectedVatRate;
    }
}
