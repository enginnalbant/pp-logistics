# PORT PILATES — Rust (WASM) Hibrit 3D Yükleme Simülatörü Tasarım Dokümanı

**Tarih:** 2026-12-28  
**Kaynak Referans:** [20_konteyner_ak_ll_y_kleme_sim_lat_r_(2).html](file:///home/antigravity/upload/aa8a5839-618e-4a5d-8220-e7ab0a95dda1/20_konteyner_ak_ll_y_kleme_sim_lat_r_(2).html)  
**Hedef Proje Dizini:** `/home/antigravity/port-pilates-sim`

---

## 1. Amaç ve Neden

Mevcut tek dosyalı (2.578 satır) **PORT PILATES — 3D Konteyner & Tenteli Araç Akıllı Yükleme Simülatörü** uygulamasını; iş mantığı, fizik/CoG hesapları ve çarpışmasız animasyon koreografisi **Rust (WebAssembly)** ile yazılmış, görselleştirme ve etkileşim katmanı ise modern hibrit GPU/animasyon yığını (**Three.js + PixiJS + WebGPU/WebGL + anime.js + Motion**) üzerine kurulu temiz, modüler bir HTML web uygulamasına dönüştürmek.

Temel hedefler:
- Tüm lojistik, optimizasyon, ağırlık merkezi (CoG), blokaj algılama ve koreografi kurallarını tip-güvenli, birim testli (`cargo test`) tek doğruluk kaynağı (single source of truth) olarak Rust çekirdeğinde toplamak.
- Orijinal uygulamadaki tüm kullanıcı özelliklerini (%100 özellik eşliği) korurken, 3D ve 2D sahneleri WebGPU öncelikli + WebGL2 geri dönüşlü (fallback) modern GPU motorlarına yükseltmek.
- Hem standart statik web paketi (`dist/`) hem de tek dosya olarak açılabilen taşınabilir HTML çıktısı (`dist-single/index.html`) üretebilmek.

---

## 2. Kapsam: Hedefler, Kapsam Dışı ve Anti-Hedefler

### Hedefler
1. **%100 Özellik Eşliği:**
   - **5 Araç Tipi:** `20' DC` (589.8×235.2×239.3 cm, 4P), `20' HC` (269.8 cm, 4P), `40' DC` (1203.2 cm, 10P), `40' HC` (269.8 cm, 10P), `13.6m Tenteli Tır` (1360×248×270 cm, 10P).
   - **2 Erişim Modu:** Kapalı Konteyner (arkadan erişim; ön blokaj varsa 3 fazlı çıkar → yükle → geri tak koreografisi) ve Tenteli (iki yandan açılan perde; blokaj varsa yandan 90° forklift girişi).
   - **İstifleme & Optimizasyon:** 150 cm (3'lü) ve 200 cm (4'lü) modları; arkadan öne, sağdan sola (`Sağ Arka → Sol Arka → Sağ Ön → Sol Ön`) dengeli palet dağıtımı; kapasite taşma (`overflowStacks`) algılama.
   - **İki Yükleme Motoru:** Çarpışmasız 3D eklemli forklift (dönen tekerlekler, hareketli direk/çatal, flaşör tepe lambası, far konileri) ve Holo-Lift manyetik lazer ışını modu.
   - **Etkileşim:** 3D sahnede sürükle-bırak (yer değiştirme/taşıma pad'leri + yay animasyonu), hover/drag ipuçları, tıklayıp odaklanma; PixiJS tabanlı 2D üstten haritada sürükle-bırak ve tıklama; 6 kamera önayarı (`iso`, `top`, `side`, `door`, `follow`, `orbit360`) + orbit/pan/zoom.
   - **Görsel Katmanlar:** Kapı/tente animasyonu, X-Ray şeffaf duvarlar, orta kanal hava yastığı, 3D CoG küre/halka/şakül, 3D yüzen HUD etiketleri, aydınlık/karanlık sahne teması, hız seçimi (`0.5x`, `1x`, `1.6x`).
   - **Telemetri & Lojistik Asistanı:** Düzenlenebilir ekipman (20–500 kg) ve palet darası (5–100 kg), brüt/net/dara ağırlık, kalan kapasite, hacim/taban/yük limiti yüzdeleri, verim notu (`A+`, `A`, `B`, `C`), X/Z CoG denge çubukları, palet istif dağılım çubuğu, interaktif palet envanteri, akıllı uyarı/öneri kartları, yükleme planını panoya kopyalama, Web Audio sentezli ses efektleri ve "Blokaj Senaryosunu Test Et" demosu.
2. **Rust Tek Doğruluk Kaynağı:** Paletleme, slot geometrisi, metrik/CoG, blokaj çözümü, koreografi zaman çizelgesi ve durum yönetimi yalnızca Rust tarafında bulunur; JavaScript/TypeScript tarafında domain mantığı kopyalanmaz.
3. **WebGPU Öncelikli + WebGL2 Otomatik Geri Dönüş:** Hem Three.js hem PixiJS açılışta WebGPU'yu dener; desteklenmeyen tarayıcı veya ortamlarda (örn. headless Chromium, eski GPU) hatasız biçimde WebGL2'ye geçer ve aktif grafik motorunu (`WebGPU` / `WebGL2`) arayüzde küçük bir rozetle gösterir.
4. **Anlamlı Kütüphane Görev Dağılımı:**
   - **Three.js:** 3D konteyner/tenteli sahnesi, prosedürel karton/ahşap/oluklu sac dokuları, forklift, Holo-Lift, 3D raycast sürükle-bırak, kamera ve efektler.
   - **PixiJS v8:** Sağ telemetri panelindeki **Etkileşimli 2D Üstten Yükleme Haritası & Canlı CoG Radarı** (vektörel slot karoları, sağ/sol hat ve orta kanal gösterimi, sürükle-bırak hayalet önizleme, nabız atan CoG nişangahı).
   - **anime.js:** Telemetri SVG dairesel halkaları (`ringVol`, `ringFloor`, `ringPayload`), KPI sayı geçişleri ve CoG denge göstergesi animasyonları.
   - **Motion:** Liquid Glass arayüz mikro-etkileşimleri (toast bildirim giriş/çıkış yayları, sağ panel daraltma/genişletme, mobil çekmeceler, kart kademeli girişi, manuel düzen rozeti ve buton dokunma tepkileri).

### Kapsam Dışı (Non-Goals)
- Sunucu tarafı backend, veritabanı, kullanıcı oturumu veya bulut kayıt.
- PORT PILATES sabit koli/palet ölçüleri (`50×240×90 cm` koli, `15×240×90 cm` palet) dışında çoklu farklı ürün boyutlu serbest 3D bin-packing.
- Yerel masaüstü (Electron/Tauri) veya mobil uygulama paketlemesi.

### Anti-Hedefler (Kaçınılacak Başarısızlıklar)
- WebGPU olmayan tarayıcıda siyah/boş ekran veya konsol hatası oluşması.
- Aynı lojistik/CoG/blokaj hesaplarının hem Rust'ta hem JS'de çift yazılması.
- Konteyner değiştirme veya ardışık animasyonlarda GPU geometri/doku belleği sızıntısı veya takılı kalan animasyon işleri (`activeJobId` yarış durumu).
- Orijinal Türkçe arayüz metinlerinin, etiketlerin veya "Liquid Glass" koyu estetiğinin bozulması.

---

## 3. Değerlendirilen Yaklaşımlar ve Seçim

1. **%100 Saf Rust (WASM + Özel WebGL2 Motoru + DOM):** Sıfır JS bağımlılığı sağlar ancak Three.js'in hazır sahne/gölge/malzeme yapısını sıfırdan WebGL2 ile yeniden yazmayı gerektirir. *Elenen yaklaşım.*
2. **Hibrit (Rust WASM Çekirdeği + Three.js + PixiJS + WebGPU/WebGL + anime.js + Motion) — *Seçilen*:** Tüm lojistik, fizik/CoG ve koreografi çekirdeği Rust WASM ile yazılır; 3D sahne Three.js (WebGPU/WebGL2), 2D etkileşimli harita & CoG radarı PixiJS v8 (WebGPU/WebGL), telemetri animasyonları anime.js ve arayüz geçişleri Motion ile güçlendirilir.
3. **Rust Sunucu (Axum) + Statik HTML:** Sunucu süreci gerektirdiğinden tek başına açılabilen HTML uygulaması hedefiyle çelişir. *Elenen yaklaşım.*

---

## 4. Sistem Mimarisi

### 4.1 Proje Dizini Yapısı
```text
/home/antigravity/port-pilates-sim/
├── Cargo.toml                  # Rust workspace (sim-core + sim-wasm)
├── crates/
│   ├── sim-core/               # Saf Rust (WASM bağımsız, cargo test ile test edilir)
│   │   ├── Cargo.toml
│   │   └── src/
│   │       ├── lib.rs
│   │       ├── constants.rs    # FIXED ölçüler, 5 araç tanımı (ContainerSpec)
│   │       ├── packing.rs      # distribute_items, slot yerleşimi, blokaj & bekleme alanı
│   │       ├── metrics.rs      # CoG, ağırlık, hacim, verim notu, akıllı öneriler, plan metni
│   │       ├── choreography.rs # Kare-bazlı deterministik forklift, Holo-Lift & arc-swap motoru
│   │       └── engine.rs       # SimEngine durum makinesi & komut API'si
│   └── sim-wasm/               # wasm-bindgen + serde köprüsü
│       ├── Cargo.toml
│       └── src/
│           └── lib.rs          # WasmSimEngine dışa aktarımı
├── web/                        # Vite + TypeScript ön yüz
│   ├── package.json
│   ├── tsconfig.json
│   ├── vite.config.ts          # Standart dist/ + tek dosya HTML build profilleri
│   ├── index.html              # Liquid Glass 3 sütunlu yerleşim
│   └── src/
│       ├── main.ts             # Başlatma, rAF döngüsü, köprü orkestrasyonu
│       ├── styles.css          # Liquid Glass + responsive stiller (CDN bağımsız)
│       ├── types.ts            # Rust snapshot & event tipleri
│       ├── wasmBridge.ts       # WASM yükleyici (standart & inline base64 destekli)
│       ├── threeScene.ts       # Three.js WebGPU/WebGL2 3D sahne, dokular, raycast & 3D sürükle-bırak
│       ├── pixiMap.ts          # PixiJS v8 WebGPU/WebGL 2D harita, sürükle-bırak & CoG radarı
│       ├── animations.ts       # anime.js (telemetri halkaları/sayaçlar) + Motion (UI yayları)
│       ├── audio.ts            # Web Audio sentezleyici (Rust SoundEvent tüketicisi)
│       └── ui.ts               # Sol/sağ panel kontrolleri, palet envanteri, asistan, kopyala
└── scripts/
    └── build.sh                # wasm-pack/wasm-bindgen + vite build + tek dosya HTML üretimi
```

### 4.2 Tek Yönlü Veri ve Kare Akışı
```text
Kullanıcı Etkileşimi (DOM Butonları / 3D Sürükle-Bırak / PixiJS 2D Harita)
        │
        ▼
  WasmSimEngine (Rust WASM)
  ├─ Komutu işler, aktif işi gerekirse iptal eder (job_id++)
  ├─ Paletleme, blokaj tespiti ve koreografi adımlarını kuyruğa alır
  └─ Her animasyon karesinde: tick(raw_dt_sec) -> FrameUpdate
        │
        ├──► FrameSnapshot (Forklift pozu, çatal Y, tekerlek açısı, flaşör,
        │    kapı/tente açıklığı, canlı paletler & yay pozları, geçici bekleme paletleri,
        │    Holo-Lift ışını, aktif efekt tetikleri, durum metni)
        │       ├─► ThreeScene.applyFrame(...)  [WebGPU -> WebGL2 fallback]
        │       └─► PixiMap.sync(...)           [WebGPU -> WebGL fallback]
        ├──► MetricsSnapshot (sadece durum/metrik değiştiğinde ui_dirty=true)
        │       ├─► UIRenderer.update(...)
        │       └─► TelemetryAnimator (anime.js halkalar, sayaçlar, CoG çubukları)
        └──► Events[] (SoundEvent -> AudioFX, ToastEvent -> Motion Toast, EffectEvent -> 3D FX)
```

### 4.3 Rust Çekirdeği Tasarımı (`crates/sim-core`)
- **Deterministik Kare-Tabanlı Koreografi (`choreography.rs`):** Orijinal JS kodundaki `async/await` zinciri yerine, Rust içinde sıralı adım kuyruğu (`VecDeque<ChoreoStep>`) kullanılır. Her `tick(raw_dt)` çağrısı `dt = raw_dt.min(0.05) * speed_mult` ile aktif adımı ilerletir:
  - `EnsureAccessOpen { dur }` — Kapı ve tenteli modda yan perdeleri yumuşakça açar.
  - `MoveForklift { to_x, to_z, to_rot_y, dur }` — Cubic easing ile çarpışmasız hareket; kat edilen mesafeden tekerlek dönüş açısını günceller.
  - `LiftForks { to_y, dur }` — Sine easing ile çatal ve iç direk yüksekliğini günceller; anlamlı farkta `SoundEvent::Hydraulic` yayınlar.
  - `AttachPayload` / `ClearPayload` — Taşınan paleti veya yandan taşınan koliyi forklift çatallarına bağlar.
  - `CommitSlot { slot_idx, box_count }` / `StageBlocker` / `UnstageBlocker` — Sahnedeki canlı palet ve geçici bekleme alanı kayıtlarını günceller; `SoftSeat`, `SpawnRing`, `SpawnSparks` olaylarını yayınlar.
  - `HoloLift { slot_idx, old_count, new_count, dur }` — Forklift kapalıyken manyetik lazer ışını + tarama halkası + yumuşak indirme animasyonu.
  - `ArcSwap { from_idx, to_idx, ... }` — 3D veya 2D manuel sürükle-bırak sonrası parabolik yay geçişi.
  - `FinishJob { status_text, toast }` — Tamamlanma akoru (`SoundEvent::Complete`), durum metni ve toast bildirimi.
- **Kapsamlı Birim Testleri (`cargo test`):**
  - `distribute_items`: 0..40 arası miktarlar, 150cm (`4 → 2+2`, `7 → 3+2+2`) ve 200cm (`4 → 4`, `5 → 3+2`, `16 → 4+4+4+4`) kuralları.
  - `get_slots_for_container`: 20' (4 slot) ve 40'/Tenteli (10 slot) koordinatları, sağ (-Z) önce sol (+Z) sonra sıralama.
  - `get_blocking_slots`: Aynı hatta kapıya daha yakın dolu slotları önden arkaya doğru sırayla döndürme.
  - `compute_metrics`: Net/dara/brüt ağırlık, hacim/taban/yük limiti yüzdeleri, CoG koordinatları, stabilite eşikleri (`|Z|>35cm`, `|X|>0.22*L`), verim notu ve taşma uyarıları.
  - `choreography`: Kapalı konteyner blokaj senaryosunda 3 fazın (çıkar → yükle → geri tak) sırayla çalışıp başlangıçtaki ön paleti yerine geri koyduğunu ve iş iptalinde (`job_id++`) yarım kalan adımların temizlendiğini doğrulayan simülasyon testleri.

### 4.4 Frontend GPU & Animasyon Katmanı (`web/src/`)
- **Three.js (`threeScene.ts`) — WebGPU + WebGL2:**
  - Önce `navigator.gpu` varlığı kontrol edilip `three/webgpu` içinden `WebGPURenderer` başlatılmaya çalışılır (`await renderer.init()`); destek yoksa veya başlatma hata verirse otomatik olarak `THREE.WebGLRenderer` (antialias, PCFSoftShadowMap, ACESFilmicToneMapping) ile devam edilir.
  - Aktif render motoru üst durum çubuğunda rozet olarak gösterilir (`GPU: WebGPU` veya `GPU: WebGL2`).
  - Orijinal 2D Canvas prosedürel dokuları (`PORT PILATES` uzun/kısa karton, ahşap palet, oluklu sac, ahşap zemin, slot zemin işaretlemesi, geçici bekleme alanı) birebir korunur.
  - 3D sürükle-bırak, raycast hover, 6 kamera önayarı, 3D HUD etiket projeksiyonu, dunnage hava yastıkları, 3D CoG göstergesi, genişleyen halkalar ve mikro kıvılcımlar eksiksiz uygulanır.
- **PixiJS v8 (`pixiMap.ts`) — WebGPU + WebGL:**
  - Sağ telemetri panelindeki `map2DGrid` alanında `PIXI.Application` (`preference: 'webgpu'`, otomatik WebGL geri dönüşlü, yüksek DPI `resolution: devicePixelRatio`) çalışır.
  - Konteyner zemin planını üstten (üstte Arka Duvar, altta Kapı; solda Sol Hat, ortada Orta Kanal/Hava Yastığı göstergesi, sağda Sağ Hat) keskin vektör grafiklerle çizer.
  - Slotlara tıklayarak 3D kamerayı o palete odaklama ve dolu slotu başka bir slota **sürükleyip bırakarak** Rust `execute_manual_swap` komutunu tetikleme özelliğini taşır.
  - Canlı CoG konumunu nabız atan kırmızı-beyaz radar noktası ve eksen çizgileriyle gösterir.
- **anime.js + Motion (`animations.ts`):**
  - `anime.js`: Dairesel SVG telemetri halkalarının (`strokeDashoffset`), ana KPI sayı göstergelerinin ve CoG X/Z eksen noktalarının akıcı geçişleri.
  - `Motion`: Toast bildirimi yaylı açılış/kapanış, sağ telemetri paneli daraltma/genişletme, mobil sol/sağ çekmeceler, başlangıç kart kademeli görünümü, manuel düzen rozeti ve etkileşimli buton tepkileri.
- **Offline / CDN Bağımsızlık:**
  - Tailwind CDN yerine kendi yerel CSS'imiz (veya derleme zamanında üretilen CSS) paketlenir; uygulama internetsiz ortamda bile eksiksiz çalışır.

### 4.5 Paketleme Çıktıları
1. **Standart Web Uygulaması (`dist/`):** `index.html` + derlenmiş JS/CSS + `.wasm` (herhangi bir statik sunucuda veya önizleme sunucusunda doğrudan çalışır).
2. **Tek Dosya Taşınabilir HTML (`dist-single/port-pilates-sim.html`):** JS, CSS ve base64 kodlu `.wasm` ikilisi tek `.html` dosyasına gömülü olarak üretilir; çift tıklayarak veya paylaşarak doğrudan tarayıcıda açılabilir.

---

## 5. Kısıtlar ve Bilinen Dikkat Noktaları

- Ortamda `rustc 1.100.0`, `cargo`, `rustup`, `node`, `npm` hazır; `wasm32-unknown-unknown` hedefi `rustup target add` ile eklenecek ve `wasm-bindgen-cli` kurulacaktır.
- `three` (`0.188.0`), `pixi.js` (`8.24.0`), `animejs` (`5.1.0`), `motion` (`15.0.3`) ve `vite` (`8.4.6`) npm üzerinden erişilebilirdir.
- Three.js `WebGPURenderer` bazı malzemelerde/çizgilerde WebGLRenderer'dan ufak API farkları gösterebilir; bu nedenle `threeScene.ts` ortak malzeme fabrikası kullanacak ve `WebGPURenderer` başlatma aşamasında herhangi bir hata yakalanırsa sessizce `WebGLRenderer`'a geçecektir.
- Proje dosyaları `$HOME` dizinini kirletmemek için `/home/antigravity/port-pilates-sim/` altında organize edilecektir (bu benim önerdiğim yerdir; isterseniz farklı bir klasör adı seçebilirsiniz).

---

## 6. Uygulayıcıya (Builder) Bırakılan Detaylar

- `wasm-bindgen-cli` sürümünün `Cargo.toml` içindeki `wasm-bindgen` crate sürümüyle birebir eşleştirilmesi.
- `animejs` v5 ve `motion` v15'in kurulu sürümündeki kesin ESM import/API imzalarının doğrulanması.
- Three.js `WebGPURenderer` ile `WebGLRenderer` arasındaki ışık yoğunluğu / ton eşleme kalibrasyonu.
- Tek dosya HTML paketlemesinin `vite-plugin-singlefile` veya ufak bir Node post-build betiğiyle gerçekleştirilmesi.
- `sim-core` içi modül ve yardımcı fonksiyon ayrımı.
