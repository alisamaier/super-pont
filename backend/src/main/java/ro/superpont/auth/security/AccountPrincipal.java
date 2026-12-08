package ro.superpont.auth.security;

import java.util.List;
import java.util.UUID;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import ro.superpont.auth.model.User;

public final class AccountPrincipal extends org.springframework.security.core.userdetails.User {
    private static final long serialVersionUID = 2L;
    private final UUID accountId;
    private final long passwordVersion;
    private final UUID rememberSeries;

    public AccountPrincipal(User user) {
        this(user, null);
    }

    public AccountPrincipal(User user, UUID rememberSeries) {
        super(user.getId().toString(), user.getPasswordHash(), user.isEmailVerified() && user.isActive(), true, true, true,
                List.of(new SimpleGrantedAuthority("ROLE_" + user.getRole().name())));
        this.passwordVersion = user.getPasswordVersion();
        this.accountId = user.getId();
        this.rememberSeries = rememberSeries;
    }

    public long getPasswordVersion() {
        return passwordVersion;
    }

    public UUID getAccountId() { return accountId; }
    public UUID getRememberSeries() { return rememberSeries; }
}
