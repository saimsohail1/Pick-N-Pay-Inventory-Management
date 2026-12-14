package com.picknpay.service;

import com.picknpay.dto.DailyReportDTO;
import com.picknpay.dto.SaleDTO;
import com.picknpay.dto.SaleItemDTO;
import com.picknpay.dto.SalePaymentDTO;
import com.picknpay.entity.PaymentMethod;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

@SpringBootTest
@ActiveProfiles("test")
@Transactional
class SalePaymentMethodIntegrationTest {

    @Autowired
    private SaleService saleService;

    @Autowired
    private EntityManager entityManager;

    @BeforeEach
    void clearSales() {
        entityManager.createNativeQuery("DELETE FROM sale_payments").executeUpdate();
        entityManager.createNativeQuery("DELETE FROM sale_items").executeUpdate();
        entityManager.createNativeQuery("DELETE FROM sales").executeUpdate();
        entityManager.createNativeQuery("DELETE FROM order_ticket_counters").executeUpdate();
    }

    @Test
    void cashSaleCanBeCorrectedToCardAndReportMovesWithIt() {
        SaleDTO sale = saleService.createSale(sale(PaymentMethod.CASH, "12.50", null));

        SaleDTO updated = saleService.updatePaymentMethod(sale.getId(), PaymentMethod.CARD);
        reload();

        assertEquals(PaymentMethod.CARD, updated.getPaymentMethod());
        assertEquals(PaymentMethod.CARD, saleService.getSaleById(sale.getId()).orElseThrow().getPaymentMethod());
        assertEquals(0, new BigDecimal("12.50").compareTo(saleService.getSaleById(sale.getId()).orElseThrow().getTotalAmount()));

        DailyReportDTO report = saleService.getDailyReport(LocalDate.now());
        assertEquals(0, BigDecimal.ZERO.compareTo(report.getCashAmount()));
        assertEquals(0, new BigDecimal("12.50").compareTo(report.getCardAmount()));
    }

    @Test
    void splitSaleSwitchedToCashDropsItsSplitRows() {
        SaleDTO sale = saleService.createSale(sale(PaymentMethod.SPLIT, "20.00", List.of(
                split(PaymentMethod.CASH, "5.00"),
                split(PaymentMethod.CARD, "15.00"))));
        reload();
        assertEquals(2, splitRowCount(sale.getId()));

        saleService.updatePaymentMethod(sale.getId(), PaymentMethod.CASH);
        reload();

        assertEquals(0, splitRowCount(sale.getId()));
        SaleDTO stored = saleService.getSaleById(sale.getId()).orElseThrow();
        assertEquals(PaymentMethod.CASH, stored.getPaymentMethod());
        assertTrue(stored.getPaymentSplits() == null || stored.getPaymentSplits().isEmpty());

        DailyReportDTO report = saleService.getDailyReport(LocalDate.now());
        assertEquals(0, new BigDecimal("20.00").compareTo(report.getCashAmount()));
        assertEquals(0, BigDecimal.ZERO.compareTo(report.getCardAmount()));
    }

    @Test
    void onlyCashOrCardAreAccepted() {
        SaleDTO sale = saleService.createSale(sale(PaymentMethod.CASH, "4.00", null));

        assertThrows(RuntimeException.class, () -> saleService.updatePaymentMethod(sale.getId(), PaymentMethod.SPLIT));
        assertThrows(RuntimeException.class, () -> saleService.updatePaymentMethod(sale.getId(), null));
        assertThrows(RuntimeException.class, () -> saleService.updatePaymentMethod(-1L, PaymentMethod.CARD));
    }

    private void reload() {
        entityManager.flush();
        entityManager.clear();
    }

    private long splitRowCount(Long saleId) {
        return ((Number) entityManager.createNativeQuery("SELECT COUNT(*) FROM sale_payments WHERE sale_id = ?1")
                .setParameter(1, saleId).getSingleResult()).longValue();
    }

    private SaleDTO sale(PaymentMethod method, String amount, List<SalePaymentDTO> splits) {
        SaleItemDTO line = new SaleItemDTO();
        line.setItemName("Quick Sale");
        line.setQuantity(1);
        line.setUnitPrice(new BigDecimal(amount));
        line.setTotalPrice(new BigDecimal(amount));

        SaleDTO dto = new SaleDTO();
        dto.setPaymentMethod(method);
        dto.setTotalAmount(new BigDecimal(amount));
        dto.setSaleItems(List.of(line));
        dto.setPaymentSplits(splits);
        return dto;
    }

    private SalePaymentDTO split(PaymentMethod method, String amount) {
        SalePaymentDTO dto = new SalePaymentDTO();
        dto.setPaymentMethod(method);
        dto.setAmount(new BigDecimal(amount));
        return dto;
    }
}
