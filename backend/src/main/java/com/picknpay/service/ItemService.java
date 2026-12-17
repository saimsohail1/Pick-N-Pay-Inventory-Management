package com.picknpay.service;

import com.picknpay.dto.ItemDTO;
import com.picknpay.dto.PaginatedResponse;
import com.picknpay.entity.Item;
import com.picknpay.entity.Category;
import com.picknpay.repository.ItemRepository;
import com.picknpay.repository.CategoryRepository;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Pageable;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.math.BigDecimal;
import java.time.LocalDate;
import java.util.List;
import java.util.Optional;
import java.util.stream.Collectors;

@Service
@Transactional
public class ItemService {
    
    @Autowired
    private ItemRepository itemRepository;
    
    @Autowired
    private CategoryRepository categoryRepository;
    
    public List<ItemDTO> getAllItems() {
        return itemRepository.findAll().stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }
    
    public PaginatedResponse<ItemDTO> getAllItemsPaginated(int page, int size, String sortBy, String sortDir) {
        // Default sorting by id descending (newest first)
        Sort sort = sortDir != null && sortDir.equalsIgnoreCase("asc") 
            ? Sort.by(sortBy != null ? sortBy : "id").ascending()
            : Sort.by(sortBy != null ? sortBy : "id").descending();
        
        Pageable pageable = PageRequest.of(page, size, sort);
        Page<Item> itemPage = itemRepository.findAll(pageable);
        
        List<ItemDTO> content = itemPage.getContent().stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
        
        return new PaginatedResponse<>(
            content,
            itemPage.getNumber(),
            itemPage.getSize(),
            itemPage.getTotalElements(),
            itemPage.getTotalPages(),
            itemPage.isFirst(),
            itemPage.isLast()
        );
    }
    
    public Optional<ItemDTO> getItemById(Long id) {
        return itemRepository.findById(id)
                .map(this::convertToDTO);
    }
    
    public Optional<ItemDTO> getItemByBarcode(String barcode) {
        return itemRepository.findByBarcode(barcode)
                .map(this::convertToDTO);
    }
    
    public List<ItemDTO> getItemsByCategory(Long categoryId) {
        return itemRepository.findByCategoryId(categoryId).stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }
    
    /** Most results the till search returns at once. */
    public static final int SEARCH_LIMIT = 25;

    /**
     * Till search by name or barcode. Blank text returns nothing, so an empty
     * search box never loads the whole catalogue onto a slow till.
     */
    public List<ItemDTO> searchItemsByName(String name) {
        if (name == null || name.isBlank()) {
            return List.of();
        }
        String text = name.trim();
        String pattern = escapeLike(text.toLowerCase());
        return itemRepository.searchByNameOrBarcode(pattern, text, PageRequest.of(0, SEARCH_LIMIT)).stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }

    /** Makes %, _ and \ match themselves in a LIKE pattern that uses \ as its escape character. */
    static String escapeLike(String text) {
        return text.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
    }
    
    public List<ItemDTO> getAvailableItems() {
        return itemRepository.findAvailableItems().stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }
    
    public List<ItemDTO> getLowStockItems(Integer threshold) {
        return itemRepository.findLowStockItems(threshold).stream()
                .map(this::convertToDTO)
                .collect(Collectors.toList());
    }
    
    public ItemDTO createItem(ItemDTO itemDTO) {
        Item item = convertToEntity(itemDTO);
        Item savedItem = itemRepository.save(item);
        return convertToDTO(savedItem);
    }
    
    public Optional<ItemDTO> updateItem(Long id, ItemDTO itemDTO) {
        return itemRepository.findById(id)
                .map(existingItem -> {
                    existingItem.setName(itemDTO.getName());
                    existingItem.setDescription(itemDTO.getDescription());
                    existingItem.setPrice(itemDTO.getPrice());
                    existingItem.setStockQuantity(itemDTO.getStockQuantity());
                    existingItem.setBarcode(itemDTO.getBarcode());
                    
                    // Update category if provided
                    Category category = null;
                    if (itemDTO.getCategoryId() != null && !itemDTO.getCategoryId().toString().trim().isEmpty()) {
                        try {
                            category = categoryRepository.findById(itemDTO.getCategoryId()).orElse(null);
                            existingItem.setCategory(category);
                        } catch (Exception e) {
                            // If category lookup fails, set category to null
                            existingItem.setCategory(null);
                        }
                    } else {
                        existingItem.setCategory(null);
                    }
                    
                    // VAT logic: Use provided VAT, or category's VAT, or default 0%
                    // VAT should never be null - allow 0, default to 0 if null
                    if (itemDTO.getVatRate() != null) {
                        // User explicitly set VAT (including 0) - use it
                        existingItem.setVatRate(itemDTO.getVatRate());
                    } else if (category != null && category.getVatRate() != null) {
                        // No VAT provided, but category has VAT - use category's VAT
                        existingItem.setVatRate(category.getVatRate());
                    } else {
                        // No VAT and no category (or category has null VAT) - use default 0%
                        existingItem.setVatRate(new BigDecimal("0.00"));
                    }
                    
                    // Final safety check: ensure VAT is never null
                    if (existingItem.getVatRate() == null) {
                        existingItem.setVatRate(new BigDecimal("0.00"));
                    }
                    
                    existingItem.setBatchId(itemDTO.getBatchId());
                    existingItem.setGeneralExpiryDate(itemDTO.getGeneralExpiryDate());
                    
                    Item updatedItem = itemRepository.save(existingItem);
                    return convertToDTO(updatedItem);
                });
    }
    
    public boolean deleteItem(Long id) {
        try {
            if (itemRepository.existsById(id)) {
                // Item can be safely deleted - sale_items table has ON DELETE SET NULL
                // This preserves sales history while allowing item deletion
                itemRepository.deleteById(id);
                return true;
            }
            return false;
        } catch (Exception e) {
            throw new RuntimeException("Error deleting item: " + e.getMessage());
        }
    }
    
    
    public boolean updateStock(Long itemId, Integer quantityChange) {
        Optional<Item> itemOpt = itemRepository.findById(itemId);
        if (itemOpt.isPresent()) {
            Item item = itemOpt.get();
            int newStock = item.getStockQuantity() + quantityChange;
            if (newStock >= 0) {
                item.setStockQuantity(newStock);
                itemRepository.save(item);
                return true;
            }
        }
        return false;
    }
    
    private ItemDTO convertToDTO(Item item) {
        ItemDTO dto = new ItemDTO();
        dto.setId(item.getId());
        dto.setName(item.getName());
        dto.setDescription(item.getDescription());
        dto.setPrice(item.getPrice());
        dto.setStockQuantity(item.getStockQuantity());
        dto.setBarcode(item.getBarcode());
        if (item.getCategory() != null) {
            dto.setCategoryId(item.getCategory().getId());
            dto.setCategoryName(item.getCategory().getName());
        }
        dto.setVatRate(item.getVatRate());
        dto.setBatchId(item.getBatchId());
        dto.setGeneralExpiryDate(item.getGeneralExpiryDate());
        return dto;
    }
    
    private Item convertToEntity(ItemDTO dto) {
        Item item = new Item();
        item.setName(dto.getName());
        item.setDescription(dto.getDescription());
        item.setPrice(dto.getPrice());
        item.setStockQuantity(dto.getStockQuantity());
        item.setBarcode(dto.getBarcode());
        
        // Set category and use category's VAT as default if category exists and VAT not explicitly set
        Category category = null;
        if (dto.getCategoryId() != null && !dto.getCategoryId().toString().trim().isEmpty()) {
            try {
                category = categoryRepository.findById(dto.getCategoryId()).orElse(null);
                item.setCategory(category);
            } catch (Exception e) {
                // If category lookup fails, set category to null
                item.setCategory(null);
            }
        } else {
            item.setCategory(null);
        }
        
        // VAT logic: Use provided VAT, or category's VAT, or default 0%
        // VAT should never be null - allow 0, default to 0 if null
        if (dto.getVatRate() != null) {
            // User explicitly set VAT (including 0) - use it
            item.setVatRate(dto.getVatRate());
        } else if (category != null && category.getVatRate() != null) {
            // No VAT provided, but category has VAT - use category's VAT
            item.setVatRate(category.getVatRate());
        } else {
            // No VAT and no category (or category has null VAT) - use default 0%
            item.setVatRate(new BigDecimal("0.00"));
        }
        
        // Final safety check: ensure VAT is never null
        if (item.getVatRate() == null) {
            item.setVatRate(new BigDecimal("0.00"));
        }
        
        item.setBatchId(dto.getBatchId());
        item.setGeneralExpiryDate(dto.getGeneralExpiryDate());
        return item;
    }
}
