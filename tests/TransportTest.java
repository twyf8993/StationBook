package app.stationbook.local;

import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;

public final class TransportTest {
    public static void main(String[] args) throws Exception {
        Transport tr = new Transport();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1",0),0);
        String base = "http://127.0.0.1:"+server.getAddress().getPort();
        server.createContext("/", exchange -> {
            String path = exchange.getRequestURI().getPath();
            var h = exchange.getRequestHeaders();
            boolean auth = path.contains("gemini") ? "example".equals(h.getFirst("x-goog-api-key")) :
                path.contains("anthropic") ? "example".equals(h.getFirst("x-api-key")) && "2023-06-01".equals(h.getFirst("anthropic-version")) :
                "Bearer example".equals(h.getFirst("Authorization"));
            boolean method = path.equals("/list") ? exchange.getRequestMethod().equals("GET") :
                exchange.getRequestMethod().equals("POST") && new String(exchange.getRequestBody().readAllBytes(), StandardCharsets.UTF_8).equals("{}");
            int code = !auth || !method ? 400 : 200;
            if (path.equals("/redirect")) {
                exchange.getResponseHeaders().set("Location",base+"/list");
                code = 302;
            }
            byte[] bytes = "测试".getBytes(StandardCharsets.UTF_8);
            exchange.sendResponseHeaders(code,bytes.length);
            try (var out = exchange.getResponseBody()) {out.write(bytes);}
        });
        server.start();
        try {
            for (String proto : new String[]{"list","bearer","anthropic","gemini"}) {
                Transport.Result r = tr.run(1,0,base+"/"+proto,proto,"example",proto.equals("list")?"":"{}",10);
                if (r.code != 200 || !r.body.equals("测试")) throw new AssertionError(proto+" "+r.code);
            }
            if (tr.run(1,0,base+"/redirect","bearer","example","{}",10).code!=302) throw new AssertionError("redirect followed");
            tr.cancel();
            if (tr.run(1,0,base+"/list","bearer","example","",10).code!=0) throw new AssertionError("cancelled");
            System.out.println("Loopback OK: GET, POST, three authentication formats, UTF-8, redirect, cancellation");
        } finally {tr.close();server.stop(0);}
    }
}
