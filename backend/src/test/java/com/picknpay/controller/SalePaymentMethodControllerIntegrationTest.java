package com.picknpay.controller;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import jakarta.persistence.EntityManager;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.transaction.annotation.Transactional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.patch;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@SpringBootTest
@AutoConfigureMockMvc
@ActiveProfiles("test")
@Transactional
class SalePaymentMethodControllerIntegrationTest {

    @Autowired
    private MockMvc mockMvc;

    @Autowired
    private ObjectMapper objectMapper;

    @Autowired
    private EntityManager entityManager;

    @BeforeEach
    void clearTicketCounter() {
        entityManager.createNativeQuery("DELETE FROM order_ticket_counters").executeUpdate();
    }

    @Test
    void cashSaleCanBeSwitchedToCardOverHttp() throws Exception {
        long saleId = createSale("CASH", "9.50", null);

        String body = mockMvc.perform(patch("/api/sales/" + saleId + "/payment-method")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"paymentMethod\":\"CARD\"}"))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString();
        assertEquals("CARD", objectMapper.readTree(body).get("paymentMethod").asText());

        entityManager.flush();
        entityManager.clear();

        JsonNode stored = objectMapper.readTree(mockMvc.perform(get("/api/sales/" + saleId))
                .andExpect(status().isOk())
                .andReturn().getResponse().getContentAsString());
        assertEquals("CARD", stored.get("paymentMethod").asText());
        assertEquals(0, new java.math.BigDecimal("9.50").compareTo(stored.get("totalAmount").decimalValue()));
    }

    @Test
    void lowercaseMethodIsAccepted() throws Exception {
        long saleId = createSale("CARD", "3.00", null);

        mockMvc.perform(patch("/api/sales/" + saleId + "/payment-method")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"paymentMethod\":\"cash\"}"))
                .andExpect(status().isOk());
    }

    @Test
    void splitSaleSwitchedToCashOverHttpDropsSplits() throws Exception {
        long saleId = createSale("SPLIT", "20.00",
                "[{\"paymentMethod\":\"CASH\",\"amount\":5.00},{\"paymentMethod\":\"CARD\",\"amount\":15.00}]");

        mockMvc.perform(patch("/api/sales/" + saleId + "/payment-method")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"paymentMethod\":\"CASH\"}"))
                .andExpect(status().isOk());

        entityManager.flush();
        entityManager.clear();

        Number splitRows = (Number) entityManager
                .createNativeQuery("SELECT COUNT(*) FROM sale_payments WHERE sale_id = ?1")
                .setParameter(1, saleId).getSingleResult();
        assertEquals(0, splitRows.intValue());
    }

    @Test
    void badRequestsAreRejectedWithClearMessages() throws Exception {
        long saleId = createSale("CASH", "4.00", null);

        String split = mockMvc.perform(patch("/api/sales/" + saleId + "/payment-method")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"paymentMethod\":\"SPLIT\"}"))
                .andExpect(status().isBadRequest())
                .andReturn().getResponse().getContentAsString();
        assertTrue(split.contains("CASH or CARD"));

        String unknown = mockMvc.perform(patch("/api/sales/" + saleId + "/payment-method")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"paymentMethod\":\"BITCOIN\"}"))
                .andExpect(status().isBadRequest())
                .andReturn().getResponse().getContentAsString();
        assertTrue(unknown.contains("CASH or CARD"));

        String missing = mockMvc.perform(patch("/api/sales/" + saleId + "/payment-method")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{}"))
                .andExpect(status().isBadRequest())
                .andReturn().getResponse().getContentAsString();
        assertTrue(missing.contains("required"));

        String notFound = mockMvc.perform(patch("/api/sales/999999999/payment-method")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content("{\"paymentMethod\":\"CARD\"}"))
                .andExpect(status().isBadRequest())
                .andReturn().getResponse().getContentAsString();
        assertTrue(notFound.contains("Sale not found"));
    }

    private long createSale(String method, String amount, String splitsJson) throws Exception {
        String json = "{\"paymentMethod\":\"" + method + "\",\"totalAmount\":" + amount
                + ",\"saleItems\":[{\"itemName\":\"Quick Sale\",\"quantity\":1,\"unitPrice\":" + amount
                + ",\"totalPrice\":" + amount + "}]"
                + (splitsJson != null ? ",\"paymentSplits\":" + splitsJson : "")
                + "}";
        String body = mockMvc.perform(post("/api/sales")
                        .contentType(MediaType.APPLICATION_JSON)
                        .content(json))
                .andExpect(status().isCreated())
                .andReturn().getResponse().getContentAsString();
        return objectMapper.readTree(body).get("id").asLong();
    }
}
