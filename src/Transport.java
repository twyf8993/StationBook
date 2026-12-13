package app.stationbook.local;

import java.net.*;
import java.io.*;
import javax.net.ssl.SSLException;
import static java.nio.charset.StandardCharsets.UTF_8;
import java.util.concurrent.*;

// HTTP is kept independent of the Activity so real loopback servers can exercise it on the JVM.
final class Transport {
    private final ConcurrentMap<Integer,HttpURLConnection> active = new ConcurrentHashMap<>();
    private final ScheduledExecutorService timer = Executors.newSingleThreadScheduledExecutor();
    private volatile int generation;

    int generation() { return generation; }
    void cancel() {
        generation++;
        for (HttpURLConnection c : active.values()) c.disconnect();
    }
    void close() { cancel(); timer.shutdownNow(); }

    static final class Result {
        final int code;
        final String body;
        Result(int code, String body) { this.code = code; this.body = body; }
    }

    Result run(int id, int batch, String address, String auth, String key, String payload, int seconds) {
        if (batch != generation) return new Result(0, "已取消");
        ScheduledFuture<?> deadline = null;
        try {
            URL url = new URL(address);
            String host = url.getHost();
            boolean local = "127.0.0.1".equals(host) || "localhost".equals(host) || "[::1]".equals(host);
            if (!("https".equals(url.getProtocol()) || (local && "http".equals(url.getProtocol())))
                    || url.getUserInfo() != null || host.isEmpty()) return new Result(0, "地址需为 HTTPS 或本机 HTTP");
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            active.put(id, c);
            if (batch != generation) return new Result(0, "已取消");
            int timeout = Math.max(5, Math.min(120, seconds))*1000;
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(Math.min(timeout, 15000));
            c.setReadTimeout(timeout);
            deadline = timer.schedule(c::disconnect, timeout, TimeUnit.MILLISECONDS);
            c.setRequestProperty("Accept", "application/json");
            c.setRequestProperty("User-Agent", "StationBook/1.0 Android");
            if (auth.equals("anthropic")) c.setRequestProperty("anthropic-version", "2023-06-01");
            if (!key.isEmpty()) {
                if (auth.equals("anthropic")) c.setRequestProperty("x-api-key", key);
                else if (auth.equals("gemini")) c.setRequestProperty("x-goog-api-key", key);
                else c.setRequestProperty("Authorization", "Bearer " + key);
            }
            if (!payload.isEmpty()) {
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                c.setRequestProperty("Content-Type", "application/json");
                byte[] data = payload.getBytes(UTF_8);
                c.setFixedLengthStreamingMode(data.length);
                try (OutputStream out = c.getOutputStream()) { out.write(data); }
            }
            int code = c.getResponseCode();
            if (code < 200 || code >= 300) return new Result(code, "");
            try (InputStream in = c.getInputStream(); ByteArrayOutputStream bytes = new ByteArrayOutputStream()) {
                byte[] buf = new byte[8192];
                for (int n; (n = in.read(buf)) != -1;) {
                    if (bytes.size() + n > 4194304) return new Result(0, "响应超过 4 MB");
                    bytes.write(buf, 0, n);
                }
                return new Result(code, bytes.toString("UTF-8"));
            }
        } catch (SocketTimeoutException e) { return new Result(0, "超时"); }
        catch (SSLException e) { return new Result(0, "TLS 证书或连接失败"); }
        catch (UnknownHostException e) { return new Result(0, "域名解析失败"); }
        catch (IOException | RuntimeException e) { return new Result(0, deadline != null && deadline.isDone() ? "超时" : "连接失败"); }
        finally {
            if (deadline != null) deadline.cancel(false);
            HttpURLConnection c = active.remove(id);
            if (c != null) c.disconnect();
        }
    }
}
