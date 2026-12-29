import java.io.*;
import java.nio.file.*;
import java.security.*;
import java.util.*;

// Run in Java source-file mode. Never print passwords or private material.
class VerifyIdentity {
    static final String ALIAS = "workos-release";
    static final String EXPECTED = "1FE1B22D64437C26BBBD6A5EE570A006832BA34C27EE1553DBFA140EDBA1B63C";

    static KeyStore.PrivateKeyEntry verify(InputStream input, char[] password) throws Exception {
        var store = KeyStore.getInstance("PKCS12");
        store.load(input, password);
        var entry = (KeyStore.PrivateKeyEntry) store.getEntry(ALIAS, new KeyStore.PasswordProtection(password));
        var cert = entry.getCertificate();
        byte[] digest = MessageDigest.getInstance("SHA-256").digest(cert.getEncoded());
        if (!EXPECTED.equals(HexFormat.of().withUpperCase().formatHex(digest)))
            throw new SecurityException("Unexpected certificate");
        var signature = Signature.getInstance("SHA256withRSA");
        byte[] challenge = new SecureRandom().generateSeed(32);
        signature.initSign(entry.getPrivateKey());
        signature.update(challenge);
        byte[] proof = signature.sign();
        signature.initVerify(cert);
        signature.update(challenge);
        if (!signature.verify(proof)) throw new SecurityException("Signing key mismatch");
        return entry;
    }

    public static void main(String[] args) throws Exception {
        if (args.length != 1) throw new IllegalArgumentException("Expected one keystore path");
        String local = System.getenv("WORKOS_BACKUP_SOURCE");
        char[] password = local == null ? System.console().readPassword("Backup password: ") : local.toCharArray();
        try (var source = Files.newInputStream(Path.of(args[0]))) {
            var entry = verify(source, password);
            var backup = KeyStore.getInstance("PKCS12");
            backup.load(null, null);
            char[] temporary = Base64.getEncoder().encodeToString(new SecureRandom().generateSeed(32)).toCharArray();
            try (var buffer = new ByteArrayOutputStream()) {
                backup.setEntry(ALIAS, entry, new KeyStore.PasswordProtection(temporary));
                backup.store(buffer, temporary);
                verify(new ByteArrayInputStream(buffer.toByteArray()), temporary);
            } finally { Arrays.fill(temporary, ' '); }
            System.out.println("Verified private signature, in-memory recovery and SHA-256 " + EXPECTED);
        } finally { Arrays.fill(password, ' '); }
    }
}
