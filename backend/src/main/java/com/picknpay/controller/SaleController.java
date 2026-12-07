package com.picknpay.controller;

import com.picknpay.dto.SaleDTO;
import com.picknpay.dto.SaleSummaryDTO;
import com.picknpay.dto.DailyReportDTO;
import com.picknpay.service.SaleService;
import jakarta.validation.Valid;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.*;

import java.time.LocalDateTime;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;

@RestController
@RequestMapping("/api/sales")
@CrossOrigin(origins = "*")
public class SaleController {
    
    @Autowired
    private SaleService saleService;
    
    @GetMapping
    public ResponseEntity<List<SaleSummaryDTO>> getAllSales() {
        List<SaleSummaryDTO> sales = saleService.getAllSales();
        return ResponseEntity.ok(sales);
    }
    
    @GetMapping("/today")
    public ResponseEntity<List<SaleSummaryDTO>> getTodaySales(
            @RequestParam Long userId,
            @RequestParam boolean isAdmin) {
        List<SaleSummaryDTO> sales = saleService.getTodaySales(userId, isAdmin);
        return ResponseEntity.ok(sales);
    }
    
    @GetMapping("/user/{userId}")
    public ResponseEntity<List<SaleSummaryDTO>> getSalesByUserId(@PathVariable Long userId) {
        List<SaleSummaryDTO> sales = saleService.getSalesByUserId(userId);
        return ResponseEntity.ok(sales);
    }
    
    @GetMapping("/user/{userId}/date-range")
    public ResponseEntity<?> getSalesByUserIdAndDateRange(
            @PathVariable Long userId,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime startDate,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime endDate) {
        try {
            List<SaleSummaryDTO> sales = saleService.getSalesByUserIdAndDateRange(userId, startDate, endDate);
            return ResponseEntity.ok(sales);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }
    
    @GetMapping("/admin/date-range")
    public ResponseEntity<?> getSalesByDateRangeForAdmin(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime startDate,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime endDate) {
        try {
            List<SaleSummaryDTO> sales = saleService.getSalesByDateRangeForAdmin(startDate, endDate);
            return ResponseEntity.ok(sales);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }
    
    @GetMapping("/date-range")
    public ResponseEntity<?> getSalesByDateRange(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime startDate,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime endDate) {
        try {
            List<SaleSummaryDTO> sales = saleService.getSalesByDateRange(startDate, endDate);
            return ResponseEntity.ok(sales);
        } catch (IllegalArgumentException e) {
            return ResponseEntity.badRequest().body(e.getMessage());
        }
    }
    
    @GetMapping("/daily-report")
    public ResponseEntity<DailyReportDTO> getDailyReport(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date) {
        DailyReportDTO report = saleService.getDailyReport(date);
        return ResponseEntity.ok(report);
    }
    
    @GetMapping("/daily-report/user")
    public ResponseEntity<DailyReportDTO> getDailyReportByUser(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate date,
            @RequestParam Long userId) {
        DailyReportDTO report = saleService.getDailyReportByUser(date, userId);
        return ResponseEntity.ok(report);
    }
    
    @GetMapping("/daily-report/user/date-range")
    public ResponseEntity<DailyReportDTO> getDailyReportByUserAndDateRange(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate startDate,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate endDate,
            @RequestParam Long userId) {
        DailyReportDTO report = saleService.getDailyReportByUserAndDateRange(startDate, endDate, userId);
        return ResponseEntity.ok(report);
    }
    
    @GetMapping("/daily-report/admin/date-range")
    public ResponseEntity<DailyReportDTO> getDailyReportByDateRangeForAdmin(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate startDate,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate endDate) {
        DailyReportDTO report = saleService.getDailyReportByDateRangeForAdmin(startDate, endDate);
        return ResponseEntity.ok(report);
    }
    
    @GetMapping("/total")
    public ResponseEntity<Double> getTotalSalesByDateRange(
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime startDate,
            @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE_TIME) LocalDateTime endDate) {
        Double total = saleService.getTotalSalesByDateRange(startDate, endDate);
        return ResponseEntity.ok(total);
    }
    
    @GetMapping("/{id}")
    public ResponseEntity<SaleDTO> getSaleById(@PathVariable Long id) {
        Optional<SaleDTO> sale = saleService.getSaleById(id);
        return sale.map(ResponseEntity::ok)
                .orElse(ResponseEntity.notFound().build());
    }
    
    @PostMapping
    public ResponseEntity<?> createSale(@Valid @RequestBody SaleDTO saleDTO) {
        try {
            System.out.println("Creating sale with payment method: " + saleDTO.getPaymentMethod());
            if (saleDTO.getPaymentSplits() != null) {
                System.out.println("Payment splits count: " + saleDTO.getPaymentSplits().size());
                saleDTO.getPaymentSplits().forEach(split -> {
                    System.out.println("  - " + split.getPaymentMethod() + ": " + split.getAmount());
                });
            }
            SaleDTO createdSale = saleService.createSale(saleDTO);
            return ResponseEntity.status(HttpStatus.CREATED).body(createdSale);
        } catch (RuntimeException e) {
            System.err.println("RuntimeException creating sale: " + e.getMessage());
            e.printStackTrace();
            return ResponseEntity.badRequest().body("Error creating sale: " + e.getMessage());
        } catch (Exception e) {
            System.err.println("Exception creating sale: " + e.getMessage());
            e.printStackTrace();
            return ResponseEntity.badRequest().body("Unexpected error: " + e.getMessage());
        }
    }
    
    @ExceptionHandler(MethodArgumentNotValidException.class)
    public ResponseEntity<?> handleValidationExceptions(MethodArgumentNotValidException ex) {
        String errors = ex.getBindingResult()
                .getFieldErrors()
                .stream()
                .map(error -> error.getField() + ": " + error.getDefaultMessage())
                .collect(Collectors.joining(", "));
        System.err.println("Validation error: " + errors);
        return ResponseEntity.badRequest().body("Validation error: " + errors);
    }
    
    @PutMapping("/{id}")
    public ResponseEntity<?> updateSale(@PathVariable Long id, @Valid @RequestBody SaleDTO saleDTO) {
        try {
            // Note: Admin-only restriction should be handled by frontend
            // Backend assumes proper authorization has been checked
            SaleDTO updatedSale = saleService.updateSale(id, saleDTO);
            return ResponseEntity.ok(updatedSale);
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body("Error updating sale: " + e.getMessage());
        } catch (Exception e) {
            return ResponseEntity.badRequest().body("Unexpected error: " + e.getMessage());
        }
    }
    
    @DeleteMapping("/{id}")
    public ResponseEntity<?> deleteSale(@PathVariable Long id) {
        try {
            // Note: Admin-only restriction should be handled by frontend
            // Backend assumes proper authorization has been checked
            saleService.deleteSale(id);
            return ResponseEntity.ok().body("Sale deleted successfully");
        } catch (RuntimeException e) {
            return ResponseEntity.badRequest().body("Error deleting sale: " + e.getMessage());
        } catch (Exception e) {
            return ResponseEntity.badRequest().body("Unexpected error: " + e.getMessage());
        }
    }
    
}
