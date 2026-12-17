package com.picknpay.repository;

import com.picknpay.entity.Item;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.PagingAndSortingRepository;
import org.springframework.data.repository.query.Param;
import org.springframework.stereotype.Repository;

import java.time.LocalDate;
import java.util.List;
import java.util.Optional;

@Repository
public interface ItemRepository extends JpaRepository<Item, Long>, PagingAndSortingRepository<Item, Long> {
    
    Optional<Item> findByBarcode(String barcode);
    
    List<Item> findByNameContainingIgnoreCase(String name);

    /**
     * Till search: items whose name or barcode contains the text (case-insensitive).
     * Best matches first: exact barcode, then names starting with the text, then the rest by name.
     * {@code pattern} is the lower-cased text with LIKE wildcards escaped by {@code \}.
     */
    @Query("SELECT i FROM Item i " +
           "WHERE LOWER(i.name) LIKE CONCAT('%', :pattern, '%') ESCAPE '\\' " +
           "OR (i.barcode IS NOT NULL AND LOWER(i.barcode) LIKE CONCAT('%', :pattern, '%') ESCAPE '\\') " +
           "ORDER BY CASE " +
           "  WHEN i.barcode = :exact THEN 0 " +
           "  WHEN LOWER(i.name) LIKE CONCAT(:pattern, '%') ESCAPE '\\' THEN 1 " +
           "  ELSE 2 END, LOWER(i.name), i.id")
    List<Item> searchByNameOrBarcode(@Param("pattern") String pattern,
                                     @Param("exact") String exact,
                                     Pageable pageable);

    List<Item> findByCategoryId(Long categoryId);
    
    @Query("SELECT i FROM Item i WHERE i.stockQuantity > 0")
    List<Item> findAvailableItems();
    
    @Query("SELECT i FROM Item i WHERE i.stockQuantity <= :threshold")
    List<Item> findLowStockItems(@Param("threshold") Integer threshold);
}
