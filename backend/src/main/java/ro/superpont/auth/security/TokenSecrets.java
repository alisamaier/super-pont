package ro.superpont.auth.security;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import org.springframework.security.crypto.keygen.KeyGenerators;

/** Standard SHA-256 over independent 256-bit random secrets, never account credentials. */
public final class TokenSecrets {
    private TokenSecrets() {}
    public static String generate() {
        return HexFormat.of().formatHex(KeyGenerators.secureRandom(32).generateKey());
    }
    public static String hash(String secret) {
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(secret.getBytes(StandardCharsets.US_ASCII)));
        } catch (NoSuchAlgorithmException exception) { throw new IllegalStateException("SHA-256 unavailable"); }
    }
    public static boolean matches(String secret, String hash) {
        return hash != null && MessageDigest.isEqual(hash(secret).getBytes(StandardCharsets.US_ASCII),
                hash.getBytes(StandardCharsets.US_ASCII));
    }
}
