package com.picknpay.integration;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.picknpay.entity.Category;
import com.picknpay.entity.Item;
import com.picknpay.repository.CategoryRepository;
import com.picknpay.repository.ItemRepository;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.autoconfigure.web.servlet.AutoConfigureMockMvc;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.http.MediaType;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.MvcResult;
import org.springframework.web.util.UriUtils;

import java.math.BigDecimal;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.ResultSet;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/**
 * Runs the real backend against a real, throwaway PostgreSQL database and walks the till's
 * paths: scanning barcodes, searching items, and taking payment.
 *
 * Needs PostgreSQL on localhost:5432 (user postgres, password 1234, as on the tills).
 * The database picknpay_it is created if missing and its tables are rebuilt on every run.
 * Override with TEST_DB_HOST / TEST_DB_PORT / TEST_DB_USER / TEST_DB_PASSWORD.
 */
@SpringBootTest
@AutoConfigureMockMvc
class TillFlowIntegrationTest {

    private static final String DB = "picknpay_it";
    private static final AtomicInteger SEQ = new AtomicInteger();

    @DynamicPropertySource
    static void database(DynamicPropertyRegistry registry) throws Exception {
        String host = env("TEST_DB_HOST", "localhost");
        String port = env("TEST_DB_PORT", "5432");
        String user = env("TEST_DB_USER", "postgres");
        String password = env("TEST_DB_PASSWORD", "1234");
        String server = "jdbc:postgresql://" + host + ":" + port + "/";
        try (Connection c = DriverManager.getConnection(server + "postgres", user, password);
             Statement s = c.createStatement();
             ResultSet rs = s.executeQuery("SELECT 1 FROM pg_database WHERE datname = '" + DB + "'")) {
            if (!rs.next()) {
                s.execute("CREATE DATABASE " + DB);
            }
        }
        registry.add("spring.datasource.url", () -> server + DB);
        registry.add("spring.datasource.username", () -> user);
        registry.add("spring.datasource.password", () -> password);
        registry.add("spring.jpa.hibernate.ddl-auto", () -> "create-drop");
        registry.add("spring.jpa.show-sql", () -> "false");
        registry.add("logging.level.com.picknpay", () -> "INFO");
    }

    private static String env(String name, String fallback) {
        String value = System.getenv(name);
        return value == null || value.isBlank() ? fallback : value;
    }

    @Autowired private MockMvc mvc;
    @Autowired private ObjectMapper json;
    @Autowired private ItemRepository itemRepository;
    @Autowired private CategoryRepository categoryRepository;

    private Category vapes;
    private String tag;

    @BeforeEach
    void setUp() {
        tag = "T" + SEQ.incrementAndGet() + "x" + System.nanoTime() % 100000;
        vapes = categoryRepository.save(new Category("Vapes " + tag, ""));
    }

    private Item item(String name, String barcode, String price, int stock) {
        Item item = new Item(name, "", new BigDecimal(price), stock, barcode);
        item.setCategory(vapes);
        return itemRepository.save(item);
    }

    private JsonNode getJson(String encodedUrl, int expectedStatus) throws Exception {
        MvcResult r = mvc.perform(get(URI.create(encodedUrl))).andExpect(status().is(expectedStatus)).andReturn();
        String body = r.getResponse().getContentAsString();
        return body.isEmpty() ? null : json.readTree(body);
    }

    /** Barcode lookup, encoding the barcode the way the till does (encodeURIComponent). */
    private JsonNode scan(String barcode, int expectedStatus) throws Exception {
        return getJson("/api/items/barcode/" + UriUtils.encodePathSegment(barcode, StandardCharsets.UTF_8), expectedStatus);
    }

    /** Item search, encoding the text the way the till does. */
    private JsonNode search(String text) throws Exception {
        return getJson("/api/items/search?name=" + UriUtils.encodeQueryParam(text, StandardCharsets.UTF_8), 200);
    }

    private MvcResult postSale(Object body) throws Exception {
        return mvc.perform(post("/api/sales").contentType(MediaType.APPLICATION_JSON)
                .content(json.writeValueAsString(body))).andReturn();
    }

    private static Map<String, Object> line(Item item, int qty) {
        BigDecimal total = item.getPrice().multiply(BigDecimal.valueOf(qty));
        return Map.of("itemId", item.getId(), "quantity", qty, "unitPrice", item.getPrice(),
                "totalPrice", total, "vatRate", 23);
    }

    private static Map<String, Object> sale(String method, List<Map<String, Object>> lines) {
        BigDecimal total = lines.stream().map(l -> (BigDecimal) l.get("totalPrice")).reduce(BigDecimal.ZERO, BigDecimal::add);
        return Map.of("totalAmount", total, "paymentMethod", method, "saleItems", lines);
    }

    private int stockOf(Item item) {
        return itemRepository.findById(item.getId()).orElseThrow().getStockQuantity();
    }

    // ---- Scanning ----

    @Test
    void scanningAKnownBarcodeReturnsTheItemWithPriceVatAndCategory() throws Exception {
        item("Lost Mary Pineapple " + tag, "693" + tag, "19.99", 12);

        JsonNode found = scan("693" + tag, 200);

        assertThat(found.get("name").asText()).isEqualTo("Lost Mary Pineapple " + tag);
        assertThat(found.get("price").decimalValue()).isEqualByComparingTo("19.99");
        assertThat(found.get("stockQuantity").asInt()).isEqualTo(12);
        assertThat(found.get("vatRate").decimalValue()).isEqualByComparingTo("23.00");
        assertThat(found.get("categoryName").asText()).isEqualTo("Vapes " + tag);
    }

    @Test
    void scanningAnUnknownBarcodeGivesNotFound() throws Exception {
        assertThat(scan("NOPE" + tag, 404)).isNull();
    }

    @Test
    void barcodeWithSpacesAndDashesIsLookedUpExactly() throws Exception {
        item("Odd Barcode " + tag, "AB-12 " + tag, "1.00", 3);

        JsonNode found = scan("AB-12 " + tag, 200);

        assertThat(found.get("name").asText()).isEqualTo("Odd Barcode " + tag);
    }

    // ---- Search ----

    @Test
    void searchFindsByPartOfTheNameIgnoringCase() throws Exception {
        item("Elf Bar Blue Razz " + tag, "111" + tag, "6.00", 5);
        item("Elf Bar Watermelon " + tag, "222" + tag, "6.00", 5);
        item("Coca Cola " + tag, "333" + tag, "2.00", 5);

        JsonNode results = search("ELF bar");
        List<String> names = names(results);

        assertThat(names).contains("Elf Bar Blue Razz " + tag, "Elf Bar Watermelon " + tag);
        assertThat(names).doesNotContain("Coca Cola " + tag);
    }

    @Test
    void searchFindsByPartOfTheBarcodeAndPutsAnExactBarcodeFirst() throws Exception {
        item("Zzz Partial Match " + tag, "999" + tag + "55", "1.00", 5);
        item("Aaa Exact Match " + tag, "999" + tag, "1.00", 5);

        JsonNode results = search("999" + tag);

        assertThat(names(results)).containsExactly("Aaa Exact Match " + tag, "Zzz Partial Match " + tag);
        JsonNode exactFirst = search("999" + tag + "55");
        assertThat(names(exactFirst).get(0)).isEqualTo("Zzz Partial Match " + tag);
    }

    @Test
    void namesStartingWithTheSearchComeBeforeOtherMatches() throws Exception {
        item("Big Mint " + tag, null, "1.00", 5);
        item("Mint Gum " + tag, null, "1.00", 5);

        JsonNode results = search("mint");
        List<String> names = names(results);

        assertThat(names.indexOf("Mint Gum " + tag)).isLessThan(names.indexOf("Big Mint " + tag));
    }

    @Test
    void blankSearchReturnsAnEmptyList() throws Exception {
        assertThat(search("")).isEmpty();
        assertThat(search("   ")).isEmpty();
    }

    @Test
    void percentAndUnderscoreAreSearchedLiterally() throws Exception {
        item("Deal 100% " + tag, null, "1.00", 5);
        item("Plain " + tag, null, "1.00", 5);

        List<String> names = names(search("100% " + tag));
        assertThat(names).containsExactly("Deal 100% " + tag);
        assertThat(search("%%%" + tag + "zzz")).isEmpty();
        assertThat(search("____" + tag + "zzz")).isEmpty();
    }

    @Test
    void searchReturnsAtMost25Items() throws Exception {
        for (int i = 0; i < 30; i++) {
            item("Bulk " + tag + " " + i, null, "1.00", 5);
        }

        assertThat(search("Bulk " + tag)).hasSize(25);
    }

    // ---- Payment ----

    @Test
    void cashSaleTakesStockAndTheNextScanSeesTheNewCount() throws Exception {
        Item vape = item("Cash Vape " + tag, "C" + tag, "19.99", 10);

        MvcResult r = postSale(sale("CASH", List.of(line(vape, 3))));

        assertThat(r.getResponse().getStatus()).isEqualTo(201);
        assertThat(stockOf(vape)).isEqualTo(7);
        assertThat(scan("C" + tag, 200).get("stockQuantity").asInt()).isEqualTo(7);
    }

    @Test
    void cardSaleOfSeveralItemsIsSaved() throws Exception {
        Item a = item("Card A " + tag, "CA" + tag, "6.00", 4);
        Item b = item("Card B " + tag, "CB" + tag, "2.50", 4);

        MvcResult r = postSale(sale("CARD", List.of(line(a, 1), line(b, 2))));

        assertThat(r.getResponse().getStatus()).isEqualTo(201);
        JsonNode saved = json.readTree(r.getResponse().getContentAsString());
        assertThat(saved.get("totalAmount").decimalValue()).isEqualByComparingTo("11.00");
        assertThat(saved.get("saleItems")).hasSize(2);
        assertThat(stockOf(a)).isEqualTo(3);
        assertThat(stockOf(b)).isEqualTo(2);
    }

    @Test
    void refusedSaleChangesNoStockAtAll() throws Exception {
        Item plenty = item("Plenty " + tag, "P" + tag, "1.00", 10);
        Item scarce = item("Scarce " + tag, "S" + tag, "1.00", 1);

        MvcResult r = postSale(sale("CASH", List.of(line(plenty, 2), line(scarce, 2))));

        assertThat(r.getResponse().getStatus()).isEqualTo(400);
        assertThat(r.getResponse().getContentAsString()).contains("Insufficient stock for item: Scarce " + tag);
        assertThat(stockOf(plenty)).isEqualTo(10);
        assertThat(stockOf(scarce)).isEqualTo(1);
    }

    @Test
    void quickSaleWithoutAnItemIsSaved() throws Exception {
        Map<String, Object> quick = Map.of("quantity", 1, "unitPrice", 4, "totalPrice", new BigDecimal("4"),
                "vatRate", 23, "itemName", "Quick Sale (€4.00)");

        MvcResult r = postSale(sale("CASH", List.of(quick)));

        assertThat(r.getResponse().getStatus()).isEqualTo(201);
    }

    @Test
    void splitPaymentThatDoesNotAddUpIsRefusedAndKeepsStock() throws Exception {
        Item vape = item("Split Vape " + tag, "SP" + tag, "20.00", 5);
        List<Map<String, Object>> lines = List.of(line(vape, 1));
        Map<String, Object> body = Map.of("totalAmount", 20, "paymentMethod", "SPLIT", "saleItems", lines,
                "paymentSplits", List.of(Map.of("paymentMethod", "CASH", "amount", 5),
                        Map.of("paymentMethod", "CARD", "amount", 10)));

        MvcResult r = postSale(body);

        assertThat(r.getResponse().getStatus()).isEqualTo(400);
        assertThat(stockOf(vape)).isEqualTo(5);
    }

    @Test
    void splitPaymentThatAddsUpIsSaved() throws Exception {
        Item vape = item("Split OK " + tag, "SO" + tag, "20.00", 5);
        Map<String, Object> body = Map.of("totalAmount", 20, "paymentMethod", "SPLIT", "saleItems", List.of(line(vape, 1)),
                "paymentSplits", List.of(Map.of("paymentMethod", "CASH", "amount", 5),
                        Map.of("paymentMethod", "CARD", "amount", 15)));

        MvcResult r = postSale(body);

        assertThat(r.getResponse().getStatus()).isEqualTo(201);
        assertThat(stockOf(vape)).isEqualTo(4);
    }

    private static List<String> names(JsonNode array) {
        List<String> names = new ArrayList<>();
        array.forEach(n -> names.add(n.get("name").asText()));
        return names;
    }
}
