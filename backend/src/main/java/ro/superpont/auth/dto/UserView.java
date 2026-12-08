package ro.superpont.auth.dto;

import java.time.Instant;
import java.util.UUID;
import ro.superpont.auth.model.Role;
import ro.superpont.auth.model.User;

public record UserView(UUID id, String displayName, String email, Role role, Instant createdAt, boolean remembered) {
    public static UserView from(User user) {
        return new UserView(user.getId(), user.getDisplayName(), user.getEmail(),
                user.getRole(), user.getCreatedAt(), false);
    }
    public UserView withRemembered(boolean value) { return new UserView(id, displayName, email, role, createdAt, value); }
}
