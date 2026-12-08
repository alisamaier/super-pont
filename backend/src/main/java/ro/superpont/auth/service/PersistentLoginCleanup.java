package ro.superpont.auth.service;

import java.time.Clock;
import java.util.concurrent.atomic.AtomicLong;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;
import ro.superpont.auth.repository.PersistentLoginRepository;

@Component
public class PersistentLoginCleanup {
    private final PersistentLoginRepository tokens;
    private final Clock clock;
    private final AtomicLong next = new AtomicLong();
    public PersistentLoginCleanup(PersistentLoginRepository tokens, Clock clock) { this.tokens = tokens; this.clock = clock; }
    @Scheduled(initialDelay = 3_600_000, fixedDelay = 3_600_000)
    public void ifDue() {
        long now = clock.instant().toEpochMilli();
        long due = next.get();
        if (now < due || !next.compareAndSet(due, now + 3_600_000)) return;
        try { tokens.deleteExpiredOrRevoked(clock.instant()); }
        catch (org.springframework.dao.DataAccessException unavailable) { next.set(0); }
    }
}
