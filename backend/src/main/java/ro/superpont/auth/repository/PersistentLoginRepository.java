package ro.superpont.auth.repository;

import jakarta.persistence.LockModeType;
import java.time.Instant;
import java.util.Optional;
import java.util.UUID;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Lock;
import org.springframework.data.jpa.repository.Modifying;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;
import org.springframework.transaction.annotation.Transactional;
import ro.superpont.auth.model.PersistentLogin;

public interface PersistentLoginRepository extends JpaRepository<PersistentLogin, UUID> {
    @Lock(LockModeType.PESSIMISTIC_WRITE)
    Optional<PersistentLogin> findForUpdateById(UUID id);
    @Query("select p.userId from PersistentLogin p where p.id = :id")
    Optional<UUID> findUserId(@Param("id") UUID id);
    @Query("select count(p) > 0 from PersistentLogin p where p.id = :id and p.userId = :userId and p.revokedAt is null and p.expiresAt > :now")
    boolean usable(@Param("id") UUID id, @Param("userId") UUID userId, @Param("now") Instant now);
    @Modifying
    @Query("update PersistentLogin p set p.revokedAt = :now where p.userId = :userId and p.revokedAt is null")
    void revokeAll(@Param("userId") UUID userId, @Param("now") Instant now);
    @Modifying
    @Transactional
    @Query("delete from PersistentLogin p where p.expiresAt <= :now or p.revokedAt is not null")
    int deleteExpiredOrRevoked(@Param("now") Instant now);
}
