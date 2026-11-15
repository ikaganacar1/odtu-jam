# MushRush — ODTÜ Jam

Tek oyun ve tek maç sunucusu. 2D/3D görünümü ve önizlemedeki LAN/Online seçimi lobiye ortaktır. İsmail'in orijinal projesinden bağımsız bir klasördür.

## Yerel önizleme

Docker kurulu sunucu cihazında `docker compose up -d --build` çalıştır. Varsayılan dış port 3012. Aynı Wi-Fi'daki telefon ve bilgisayarlar sunucu cihazının yerel IP adresi üzerinden katılır, örneğin `http://192.168.1.6:3012/`. Oyunculara uygulama veya bilgisayar gerekmez. Sunucu, Docker çalıştırabilen bir cihazda (bilgisayar, NAS veya mini sunucu) bulunmalıdır. Wi-Fi misafir ağı cihazlar arası trafiği kapatıyorsa yerel bağlantı kurulamaz.

Önizlemede iki seçenek de değiştirilebilir ve herkese yansır. Online seçimi tek başına yerel adresi internete açmaz.

## LAN kurulumu

`.env.example` dosyasını `.env` olarak kopyala. `MUSHRUSH_NETWORK=lan` kullan, gerekirse `MUSHRUSH_BIND` değerini sunucunun LAN IP'sine sınırla. Router'da internetten port yönlendirmesi açma. Muhataplar LAN URL'si ile aynı lobiye gelir.

## Online kurulum (İsmail)

Projeyi ayrı bir servis olarak çalıştır. Ayrı bir port veya alt alan adı kullan. `MUSHRUSH_NETWORK=online`, bir `ADMIN_PASSWORD` ve port ayarla. HTTPS ters vekil kullanılıyorsa WebSocket trafiğini de aynı servise ilet. Orijinal oyun için kullanılan portu ve servisi yeniden kullanma.

LAN ve Online ayrı sunucularda çalıştıklarında ayrı lobilerdir. Bir lobinin görünümünü değiştirmek başka sunucuya oyuncu taşımaz.
