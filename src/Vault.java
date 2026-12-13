package app.stationbook.local;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.*;
import java.security.KeyStore;
import java.util.Arrays;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import static java.nio.charset.StandardCharsets.UTF_8;

final class Vault {
    private final AtomicFile store;
    private static final String ALIAS = "stationbook-v1";
    private static final String KS = "AndroidKeyStore";

    Vault(Context context) {
        store = new AtomicFile(new File(context.getNoBackupFilesDir(), "stations.enc"));
    }

    private SecretKey key(boolean create) throws Exception {
        KeyStore keys = KeyStore.getInstance(KS);
        keys.load(null);
        if (keys.containsAlias(ALIAS)) return (SecretKey) keys.getKey(ALIAS, null);
        if (!create) throw new IOException("Missing vault key");
        KeyGenerator gen = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KS);
        gen.init(new KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build());
        return gen.generateKey();
    }

    synchronized String load() throws Exception {
        if (!store.getBaseFile().exists()) return "";
        byte[] bytes = store.readFully();
        if (bytes.length < 29 || bytes[0] != 1) throw new IOException("Invalid vault");
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.DECRYPT_MODE, key(false), new GCMParameterSpec(128, Arrays.copyOfRange(bytes, 1, 13)));
        return new String(cipher.doFinal(bytes, 13, bytes.length-13), UTF_8);
    }

    synchronized void save(String data) throws Exception {
        Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
        cipher.init(Cipher.ENCRYPT_MODE, key(true));
        byte[] encrypted = cipher.doFinal(data.getBytes(UTF_8));
        if (cipher.getIV().length != 12) throw new IOException("Invalid IV");
        FileOutputStream out = store.startWrite();
        try {
            out.write(1);
            out.write(cipher.getIV());
            out.write(encrypted);
            store.finishWrite(out);
        } catch (IOException ex) {
            store.failWrite(out);
            throw ex;
        }
    }
}
