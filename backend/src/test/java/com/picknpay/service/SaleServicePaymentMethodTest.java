package com.picknpay.service;

import com.picknpay.dto.SaleDTO;
import com.picknpay.entity.PaymentMethod;
import com.picknpay.entity.Sale;
import com.picknpay.entity.SalePayment;
import com.picknpay.repository.SaleRepository;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.InjectMocks;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;

import java.math.BigDecimal;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class SaleServicePaymentMethodTest {

    @Mock
    private SaleRepository saleRepository;

    @InjectMocks
    private SaleService saleService;

    @Test
    void cashSaleBecomesCardWithoutTouchingTotal() {
        Sale sale = sale(PaymentMethod.CASH, "12.50");
        when(saleRepository.findById(1L)).thenReturn(Optional.of(sale));
        when(saleRepository.save(any(Sale.class))).thenAnswer(inv -> inv.getArgument(0));

        SaleDTO result = saleService.updatePaymentMethod(1L, PaymentMethod.CARD);

        ArgumentCaptor<Sale> saved = ArgumentCaptor.forClass(Sale.class);
        verify(saleRepository).save(saved.capture());
        assertEquals(PaymentMethod.CARD, saved.getValue().getPaymentMethod());
        assertEquals(0, new BigDecimal("12.50").compareTo(saved.getValue().getTotalAmount()));
        assertEquals(PaymentMethod.CARD, result.getPaymentMethod());
    }

    @Test
    void cardSaleBecomesCash() {
        Sale sale = sale(PaymentMethod.CARD, "8.00");
        when(saleRepository.findById(2L)).thenReturn(Optional.of(sale));
        when(saleRepository.save(any(Sale.class))).thenAnswer(inv -> inv.getArgument(0));

        SaleDTO result = saleService.updatePaymentMethod(2L, PaymentMethod.CASH);

        assertEquals(PaymentMethod.CASH, result.getPaymentMethod());
        assertEquals(PaymentMethod.CASH, sale.getPaymentMethod());
    }

    @Test
    void splitSaleLosesItsSplitRowsWhenMovedToOneMethod() {
        Sale sale = sale(PaymentMethod.SPLIT, "20.00");
        sale.getSalePayments().add(split(sale, PaymentMethod.CASH, "5.00"));
        sale.getSalePayments().add(split(sale, PaymentMethod.CARD, "15.00"));
        when(saleRepository.findById(3L)).thenReturn(Optional.of(sale));
        when(saleRepository.save(any(Sale.class))).thenAnswer(inv -> inv.getArgument(0));

        SaleDTO result = saleService.updatePaymentMethod(3L, PaymentMethod.CARD);

        assertTrue(sale.getSalePayments().isEmpty());
        assertEquals(PaymentMethod.CARD, result.getPaymentMethod());
        assertTrue(result.getPaymentSplits() == null || result.getPaymentSplits().isEmpty());
    }

    @Test
    void splitAndNullAreRejectedBeforeLoadingTheSale() {
        assertThrows(RuntimeException.class, () -> saleService.updatePaymentMethod(1L, PaymentMethod.SPLIT));
        assertThrows(RuntimeException.class, () -> saleService.updatePaymentMethod(1L, null));
        verify(saleRepository, never()).findById(anyLong());
        verify(saleRepository, never()).save(any());
    }

    @Test
    void missingSaleIsRejected() {
        when(saleRepository.findById(99L)).thenReturn(Optional.empty());

        RuntimeException error = assertThrows(RuntimeException.class,
                () -> saleService.updatePaymentMethod(99L, PaymentMethod.CARD));

        assertTrue(error.getMessage().contains("Sale not found"));
        verify(saleRepository, never()).save(any());
    }

    private Sale sale(PaymentMethod method, String total) {
        Sale sale = new Sale();
        sale.setId(1L);
        sale.setPaymentMethod(method);
        sale.setTotalAmount(new BigDecimal(total));
        return sale;
    }

    private SalePayment split(Sale sale, PaymentMethod method, String amount) {
        SalePayment payment = new SalePayment();
        payment.setSale(sale);
        payment.setPaymentMethod(method);
        payment.setAmount(new BigDecimal(amount));
        return payment;
    }
}
