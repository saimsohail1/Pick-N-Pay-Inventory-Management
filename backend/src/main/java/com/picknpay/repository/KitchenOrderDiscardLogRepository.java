package com.picknpay.repository;

import com.picknpay.entity.KitchenOrderDiscardLog;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;

import java.time.LocalDateTime;
import java.util.List;

@Repository
public interface KitchenOrderDiscardLogRepository extends JpaRepository<KitchenOrderDiscardLog, Long> {

    List<KitchenOrderDiscardLog> findByDiscardedAtBetweenOrderByDiscardedAtDesc(
            LocalDateTime startDate, LocalDateTime endDate);

    List<KitchenOrderDiscardLog> findByPerformedByUserIdAndDiscardedAtBetweenOrderByDiscardedAtDesc(
            Long performedByUserId, LocalDateTime startDate, LocalDateTime endDate);
}
