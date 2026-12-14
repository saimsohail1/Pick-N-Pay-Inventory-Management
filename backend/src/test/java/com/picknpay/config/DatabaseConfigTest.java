package com.picknpay.config;

import org.junit.jupiter.api.Test;

import java.io.InputStream;
import java.util.Properties;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotNull;

/** Guards the Khyber Grill till against being pointed back at the shop database. */
class DatabaseConfigTest {

    @Test
    void tillDefaultsToKhyberGrillDatabase() throws Exception {
        Properties props = new Properties();
        try (InputStream in = getClass().getClassLoader().getResourceAsStream("application.properties")) {
            assertNotNull(in, "application.properties must be on the classpath");
            props.load(in);
        }

        assertEquals("${DB_URL:jdbc:postgresql://localhost:5432/khybergrill}",
                props.getProperty("spring.datasource.url"));
        assertEquals("update", props.getProperty("spring.jpa.hibernate.ddl-auto"),
                "the live till must never drop or recreate tables on start");
    }
}
