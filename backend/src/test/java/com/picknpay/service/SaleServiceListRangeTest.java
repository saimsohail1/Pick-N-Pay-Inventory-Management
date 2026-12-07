package com.picknpay.service;

import org.junit.jupiter.api.Test;

import java.time.LocalDateTime;

import static org.junit.jupiter.api.Assertions.assertDoesNotThrow;
import static org.junit.jupiter.api.Assertions.assertThrows;

class SaleServiceListRangeTest {

    private final SaleService saleService = new SaleService();

    @Test
    void acceptsSingleDayRange() {
        LocalDateTime start = LocalDateTime.of(2026, 5, 1, 0, 0);
        LocalDateTime end = LocalDateTime.of(2026, 5, 1, 23, 59, 59);
        assertDoesNotThrow(() -> saleService.validateListDateRange(start, end));
    }

    @Test
    void rejectsRangeLongerThanMaxDays() {
        LocalDateTime start = LocalDateTime.of(2026, 1, 1, 0, 0);
        LocalDateTime end = LocalDateTime.of(2026, 3, 15, 0, 0);
        assertThrows(IllegalArgumentException.class,
                () -> saleService.validateListDateRange(start, end));
    }

    @Test
    void rejectsInvertedRange() {
        LocalDateTime start = LocalDateTime.of(2026, 5, 2, 0, 0);
        LocalDateTime end = LocalDateTime.of(2026, 5, 1, 0, 0);
        assertThrows(IllegalArgumentException.class,
                () -> saleService.validateListDateRange(start, end));
    }
}
