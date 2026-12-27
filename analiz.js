import { maclariHazirla, ozet, oneriler, skor, SONUC_ADI, ZAMAN_ADI } from "./lib/istatistik.js";
import { maciAnalizEt, SINIF, EVRE_ADI, kazanmaYuzdesi } from "./lib/macAnalizi.js";
import { Motor } from "./lib/motor.js";
import { Chess } from "./lib/chess.js";

// ---------- Yardımcılar ----------
const $ = (s) => document.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const yuzde = (x) => (x == null || isNaN(x) ? "–" : Math.round(x) + "%");
const ondalik = (x, b = 1) => (x == null || isNaN(x) ? "–" : x.toFixed(b).replace(".", ","));
const tarihYaz = (d) => d.toLocaleDateString("tr-TR", { day: "2-digit", month: "short", year: "numeric" });
const UZANTI = typeof chrome !== "undefined" && chrome.storage && chrome.storage.local;

const depo = {
  async al(anahtar) {
    if (UZANTI) return (await chrome.storage.local.get(anahtar))[anahtar];
    try { return JSON.parse(localStorage.getItem(anahtar)); } catch { return undefined; }
  },
  async koy(anahtar, deger) {
    if (UZANTI) return chrome.storage.local.set({ [anahtar]: deger });
    try { localStorage.setItem(anahtar, JSON.stringify(deger)); } catch { /* yer yok */ }
  },
};

function durum(metin, hata = false) {
  const d = $("#durum");
  d.textContent = metin;
  d.classList.toggle("hata", hata);
}

// ---------- Durum ----------
const S = {
  kullanici: "",
  tumMaclar: [], // filtresiz (sadece standart satranç)
  maclar: [],    // filtreli
  ozet: null,
  macFiltre: null, // { tur, deger, baslik }
  motor: null,
  analizler: new Map(), // id -> analiz sonucu
  tekMac: null, // { mac, analiz, konum }
  oncekiSekme: "genel",
};

// ---------- chess.com'dan veri ----------
async function jsonGetir(url) {
  const yanit = await fetch(url, { headers: { Accept: "application/json" } });
  if (yanit.status === 404) throw new Error("bulunamadi");
  if (yanit.status === 429) {
    await new Promise((r) => setTimeout(r, 2000));
    return jsonGetir(url);
  }
  if (!yanit.ok) throw new Error("HTTP " + yanit.status);
  return yanit.json();
}

async function arsivleriGetir(kullanici, aySayisi, { sonrakiIcin } = {}) {
  const liste = await jsonGetir(`https://api.chess.com/pub/player/${encodeURIComponent(kullanici.toLowerCase())}/games/archives`);
  let arsivler = liste.archives || [];
  if (aySayisi > 0) arsivler = arsivler.slice(-aySayisi);
  const simdi = new Date();
  const buAy = `${simdi.getUTCFullYear()}/${String(simdi.getUTCMonth() + 1).padStart(2, "0")}`;
  const oyunlar = [];
  for (let i = arsivler.length - 1; i >= 0; i--) {
    const url = arsivler[i];
    durum(`Maçlar getiriliyor… ${arsivler.length - i}/${arsivler.length} ay`);
    const anahtar = "arsiv:" + url;
    const guncelAy = url.endsWith(buAy) || i === arsivler.length - 1;
    let veri = guncelAy ? null : await depo.al(anahtar);
    if (!veri) {
      veri = await jsonGetir(url);
      if (!guncelAy) await depo.koy(anahtar, veri);
    }
    oyunlar.push(...(veri.games || []));
    if (sonrakiIcin && sonrakiIcin(oyunlar)) break;
  }
  return oyunlar;
}

function filtreUygula() {
  const zf = $("#zamanFiltre").value;
  const puanli = $("#sadecePuanli").checked;
  S.maclar = S.tumMaclar.filter((m) => (!zf || m.zamanSinifi === zf) && (!puanli || m.puanli));
  S.ozet = ozet(S.maclar);
}

async function getir(e) {
  e?.preventDefault();
  const kullanici = $("#kullanici").value.trim();
  if (!kullanici) return;
  $("#getir").disabled = true;
  try {
    const oyunlar = await arsivleriGetir(kullanici, +$("#donem").value);
    S.kullanici = kullanici;
    S.tumMaclar = maclariHazirla(oyunlar, kullanici);
    await depo.koy("ayarlar", { kullanici, donem: $("#donem").value, zaman: $("#zamanFiltre").value, puanli: $("#sadecePuanli").checked });
    filtreUygula();
    if (!S.maclar.length) {
      durum("Bu dönemde (ve seçili filtrede) maç bulunamadı.", true);
      return;
    }
    durum(`${S.maclar.length} maç analiz edildi (${tarihYaz(S.ozet.ilkTarih)} – ${tarihYaz(S.ozet.sonTarih)}).`);
    $("#sekmeler").hidden = false;
    $("#bos").hidden = true;
    hepsiniCiz();
    sekmeAc("genel");
  } catch (hata) {
    durum(hata.message === "bulunamadi" ? `“${kullanici}” adında bir chess.com kullanıcısı bulunamadı.` : "Maçlar getirilemedi: " + hata.message + ". İnternet bağlantını kontrol edip tekrar dene.", true);
  } finally {
    $("#getir").disabled = false;
  }
}

// ---------- Sekmeler ----------
function sekmeAc(ad) {
  document.querySelectorAll(".sekme").forEach((s) => (s.hidden = s.id !== ad));
  document.querySelectorAll("#sekmeler button").forEach((b) => b.classList.toggle("aktif", b.dataset.sekme === ad));
  if (ad !== "tekMac") S.oncekiSekme = ad;
  window.scrollTo({ top: 0 });
}

function hepsiniCiz() {
  genelCiz();
  acilisCiz();
  motorSekmesiCiz();
  zamanCiz();
  rakipCiz();
  maclarCiz();
}

// ---------- Ortak çizimler ----------
function cubuk(g) {
  const t = g.toplam || 1;
  return `<div class="cubuk" title="${g.G} galibiyet, ${g.B} beraberlik, ${g.M} mağlubiyet"><i class="G" style="width:${(g.G / t) * 100}%"></i><i class="B" style="width:${(g.B / t) * 100}%"></i><i class="M" style="width:${(g.M / t) * 100}%"></i></div>`;
}

function grupTablosu(gruplar, { baslik = "Ad", enFazla = 15, ad = (g) => esc(g.ad), filtre = null } = {}) {
  if (!gruplar.length) return `<p class="not">Veri yok.</p>`;
  const satirlar = gruplar.slice(0, enFazla).map((g, i) => `
    <tr ${filtre ? `class="tikla" data-filtre="${esc(filtre)}" data-deger="${esc(g.ad)}"` : ""}>
      <td>${ad(g, i)}</td>
      <td class="say">${g.toplam}</td>
      <td class="say">${g.G}/${g.B}/${g.M}</td>
      <td>${cubuk(g)}</td>
      <td class="say"><b>${yuzde(skor(g))}</b></td>
    </tr>`).join("");
  return `<table><thead><tr><th>${baslik}</th><th class="say">Maç</th><th class="say">G/B/M</th><th></th><th class="say">Skor</th></tr></thead><tbody>${satirlar}</tbody></table>
    ${gruplar.length > enFazla ? `<p class="not">İlk ${enFazla} tanesi gösteriliyor (toplam ${gruplar.length}).</p>` : ""}`;
}

function filtreDinle(kok) {
  kok.querySelectorAll("tr[data-filtre]").forEach((tr) => tr.addEventListener("click", () => {
    S.macFiltre = { tur: tr.dataset.filtre, deger: tr.dataset.deger };
    maclarCiz();
    sekmeAc("maclar");
  }));
}

function puanGrafigi(gecmis) {
  const siniflar = Object.keys(gecmis).filter((k) => gecmis[k].length >= 2);
  if (!siniflar.length) return `<p class="not">Puan grafiği için yeterli puanlı maç yok.</p>`;
  const W = 760, H = 220, P = 34;
  const hepsi = siniflar.flatMap((k) => gecmis[k]);
  const tMin = Math.min(...hepsi.map((x) => x.t)), tMax = Math.max(...hepsi.map((x) => x.t));
  const pMin = Math.min(...hepsi.map((x) => x.p)) - 20, pMax = Math.max(...hepsi.map((x) => x.p)) + 20;
  const x = (t) => P + ((t - tMin) / Math.max(1, tMax - tMin)) * (W - P - 10);
  const y = (p) => H - 22 - ((p - pMin) / Math.max(1, pMax - pMin)) * (H - 40);
  const RENK = { bullet: "#e0a030", blitz: "#5c8bb0", rapid: "#5d9a32", daily: "#b0628a" };
  const cizgiler = siniflar.map((k) => {
    const d = gecmis[k].map((n, i) => `${i ? "L" : "M"}${x(n.t).toFixed(1)},${y(n.p).toFixed(1)}`).join(" ");
    return `<path d="${d}" fill="none" stroke="${RENK[k] || "#888"}" stroke-width="2"/>`;
  }).join("");
  const izgara = [0, 0.25, 0.5, 0.75, 1].map((f) => {
    const p = Math.round(pMin + f * (pMax - pMin));
    return `<line x1="${P}" x2="${W - 10}" y1="${y(p)}" y2="${y(p)}" stroke="currentColor" opacity=".12"/><text x="2" y="${y(p) + 4}" font-size="11" fill="currentColor" opacity=".6">${p}</text>`;
  }).join("");
  const lejant = siniflar.map((k) => {
    const son = gecmis[k][gecmis[k].length - 1].p, ilk = gecmis[k][0].p;
    const fark = son - ilk;
    return `<span style="color:${RENK[k]}">● ${ZAMAN_ADI[k] || k}: ${son} (${fark >= 0 ? "+" : ""}${fark})</span>`;
  }).join(" &nbsp; ");
  return `<svg viewBox="0 0 ${W} ${H}" style="width:100%;height:auto">${izgara}${cizgiler}
    <text x="${P}" y="${H - 4}" font-size="11" fill="currentColor" opacity=".6">${tarihYaz(new Date(tMin))}</text>
    <text x="${W - 10}" y="${H - 4}" font-size="11" fill="currentColor" opacity=".6" text-anchor="end">${tarihYaz(new Date(tMax))}</text></svg>
    <div class="not">${lejant}</div>`;
}

// ---------- Genel bakış ----------
function genelCiz() {
  const o = S.ozet;
  const nedenTablo = (liste, baslik) => grupTablosu(liste, { baslik, ad: (g) => esc(SONUC_ADI[g.ad] || g.ad), enFazla: 8 });
  const d = o.dogruluk;
  $("#genel").innerHTML = `
    <div class="kart">
      <div class="sayilar">
        <div class="sayi"><b>${o.genel.toplam}</b><span>maç</span></div>
        <div class="sayi"><b style="color:var(--kazan)">${o.genel.G}</b><span>galibiyet (${yuzde((o.genel.G / o.genel.toplam) * 100)})</span></div>
        <div class="sayi"><b style="color:var(--berabere)">${o.genel.B}</b><span>beraberlik</span></div>
        <div class="sayi"><b style="color:var(--kayip)">${o.genel.M}</b><span>mağlubiyet</span></div>
        <div class="sayi"><b>${yuzde(skor(o.genel))}</b><span>skor (beraberlik yarım)</span></div>
        <div class="sayi"><b>${ondalik(d.ortalama)}</b><span>ortalama doğruluk${d.sayi ? ` (${d.sayi} maç)` : ""}</span></div>
      </div>
      ${d.sayi ? `<p class="not">Doğruluk, chess.com'da incelemesi yapılmış maçlardan gelir. Rakiplerinin ortalaması ${ondalik(d.rakipOrtalama)}; kazandığın maçlarda ${ondalik(d.kazanilan)}, kaybettiklerinde ${ondalik(d.kaybedilen)}.</p>` : `<p class="not">chess.com doğruluk puanı yalnızca incelemesi yapılmış maçlarda gelir. <b>Hamle analizi</b> sekmesinden kendi motorunla doğruluğu hesaplayabilirsin.</p>`}
    </div>
    <div class="kart"><h2>Öneriler</h2><ul class="oneri">${oneriler(o).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div>
    <div class="izgara">
      <div class="kart"><h2>Renge göre</h2>${grupTablosu([{ ad: "Beyaz", ...o.renk.beyaz }, { ad: "Siyah", ...o.renk.siyah }], { baslik: "Renk" })}</div>
      <div class="kart"><h2>Zaman kontrolüne göre</h2>${grupTablosu(o.zamanSiniflari, { baslik: "Tür", ad: (g) => esc(ZAMAN_ADI[g.ad] || g.ad) })}</div>
    </div>
    <div class="kart"><h2>Puan değişimi</h2>${puanGrafigi(o.puanGecmisi)}</div>
    <div class="izgara">
      <div class="kart"><h2>Nasıl kazandın</h2>${nedenTablo(o.nedenler.kazanma, "Rakibin")}</div>
      <div class="kart"><h2>Nasıl kaybettin</h2>${nedenTablo(o.nedenler.kaybetme, "Sen")}</div>
      <div class="kart"><h2>Beraberlikler</h2>${nedenTablo(o.nedenler.beraberlik, "Neden")}</div>
    </div>`;
}

// ---------- Açılışlar ----------
function acilisCiz() {
  const o = S.ozet;
  const ilk = o.ilkHamleler.map((g) => ({ ...g, ad: "1." + g.ad }));
  $("#acilis").innerHTML = `
    <p class="not">Bir satıra tıklarsan o açılıştaki maçların listesi açılır.</p>
    <div class="izgara">
      <div class="kart"><h2><span class="renkTasi beyaz"></span> Beyazla açılışların</h2>${grupTablosu(o.acilisBeyaz, { baslik: "Açılış", filtre: "aileBeyaz" })}</div>
      <div class="kart"><h2><span class="renkTasi siyah"></span> Siyahla açılışların</h2>${grupTablosu(o.acilisSiyah, { baslik: "Açılış", filtre: "aileSiyah" })}</div>
    </div>
    <div class="kart"><h2>En çok oynadığın varyantlar</h2>${grupTablosu(o.varyantlar, { baslik: "Varyant", filtre: "varyant", enFazla: 20 })}</div>
    <div class="izgara">
      <div class="kart"><h2>Beyazla ilk hamlen</h2>${grupTablosu(ilk, { baslik: "Hamle" })}</div>
      <div class="kart"><h2>Siyahla cevapların</h2>${grupTablosu(o.siyahCevaplar, { baslik: "Rakip ve sen" })}</div>
    </div>`;
  filtreDinle($("#acilis"));
}

// ---------- Zaman ve alışkanlıklar ----------
function zamanCiz() {
  const o = S.ozet, z = o.zaman;
  $("#zaman").innerHTML = `
    <div class="kart">
      <div class="sayilar">
        <div class="sayi"><b>${ondalik(o.ortalamaHamle, 0)}</b><span>ortalama hamle sayısı</span></div>
        <div class="sayi"><b>${z.sureylekaybedilen}</b><span>süre bitince kaybedilen</span></div>
        <div class="sayi"><b>${z.analizEdilen ? yuzde((z.sikisik / z.analizEdilen) * 100) : "–"}</b><span>maçlarda zaman sıkıntısı</span></div>
        <div class="sayi"><b>${yuzde(skor(z.sikisikSkor))}</b><span>sıkışılan maçlarda skor</span></div>
        <div class="sayi"><b>${o.enUzunGalibiyet}</b><span>en uzun galibiyet serisi</span></div>
        <div class="sayi"><b>${o.enUzunMaglubiyet}</b><span>en uzun mağlubiyet serisi</span></div>
      </div>
      <p class="not">Zaman sıkıntısı: saatin, başlangıç süresinin %10'unun altına düştüğü maçlar (günlük maçlar hariç).</p>
    </div>
    <div class="izgara">
      <div class="kart"><h2>Günün saatine göre</h2>${grupTablosu(o.saatler, { baslik: "Dilim" })}</div>
      <div class="kart"><h2>Haftanın gününe göre</h2>${grupTablosu(o.gunler, { baslik: "Gün" })}</div>
    </div>
    <div class="izgara">
      <div class="kart"><h2>Maç uzunluğuna göre</h2>${grupTablosu(o.uzunluklar, { baslik: "Uzunluk" })}</div>
      <div class="kart"><h2>Bir önceki maçın sonucuna göre</h2>
        ${grupTablosu([{ ad: "Galibiyetten sonra", ...o.galibiyettenSonra }, { ad: "Mağlubiyetten sonra", ...o.kayiptanSonra }], { baslik: "Durum" })}
        <p class="not">Yalnızca bir öncekinden en fazla 1 saat sonra başlayan maçlar sayılır.</p></div>
    </div>`;
}

// ---------- Rakipler ----------
function rakipCiz() {
  const o = S.ozet;
  $("#rakip").innerHTML = `
    <div class="kart"><h2>Rakibin puanına göre</h2>${grupTablosu(o.puanFarki, { baslik: "Rakip, senden" })}</div>
    <div class="kart"><h2>En çok karşılaştığın rakipler</h2>${grupTablosu(o.rakipler.filter((r) => r.toplam >= 2), { baslik: "Rakip", filtre: "rakip", enFazla: 20 })}
    ${o.rakipler.filter((r) => r.toplam >= 2).length ? "" : ""}</div>`;
  filtreDinle($("#rakip"));
}

// ---------- Maçlar listesi ----------
function filtreliMaclar() {
  const f = S.macFiltre;
  let l = [...S.maclar].reverse();
  if (!f) return l;
  if (f.tur === "aileBeyaz") l = l.filter((m) => m.renk === "beyaz" && m.acilisAilesi === f.deger);
  if (f.tur === "aileSiyah") l = l.filter((m) => m.renk === "siyah" && m.acilisAilesi === f.deger);
  if (f.tur === "varyant") l = l.filter((m) => m.acilis + " (" + m.renk + ")" === f.deger);
  if (f.tur === "rakip") l = l.filter((m) => m.rakip === f.deger);
  if (f.tur === "sonuc") l = l.filter((m) => m.sonuc === f.deger);
  return l;
}

function maclarCiz() {
  const l = filtreliMaclar();
  const f = S.macFiltre;
  const sonucSec = `<select id="sonucSec"><option value="">Tüm sonuçlar</option><option value="G">Galibiyetler</option><option value="B">Beraberlikler</option><option value="M">Mağlubiyetler</option></select>`;
  const satirlar = l.slice(0, 300).map((m) => {
    const a = S.analizler.get(m.id);
    return `<tr>
      <td>${tarihYaz(m.tarih)}</td>
      <td><span class="renkTasi ${m.renk}"></span></td>
      <td>${esc(m.rakip)} <span class="not">(${m.rakipPuan})</span></td>
      <td><span class="etiket ${m.sonuc}">${m.sonuc === "G" ? "Kazandın" : m.sonuc === "B" ? "Berabere" : "Kaybettin"}</span> <span class="not">${esc(SONUC_ADI[m.neden] || m.neden)}</span></td>
      <td>${esc(m.acilis)}</td>
      <td class="say">${m.hamleSayisi}</td>
      <td class="say">${a ? ondalik(a.benim.dogruluk) : m.dogruluk != null ? ondalik(m.dogruluk) : "–"}</td>
      <td><button data-ac="${esc(m.id)}">${a ? "Göster" : "Analiz et"}</button> <a href="${esc(m.url)}" target="_blank" rel="noopener">chess.com</a></td>
    </tr>`;
  }).join("");
  $("#maclar").innerHTML = `<div class="kart">
    <div class="filtre">${f && f.tur !== "sonuc" ? `<span>Filtre: <b>${esc(f.deger)}</b></span> <button id="filtreKaldir">Filtreyi kaldır</button>` : sonucSec}
      <span class="not">${l.length} maç</span></div>
    <table><thead><tr><th>Tarih</th><th></th><th>Rakip</th><th>Sonuç</th><th>Açılış</th><th class="say">Hamle</th><th class="say">Doğruluk</th><th></th></tr></thead><tbody>${satirlar}</tbody></table>
    ${l.length > 300 ? `<p class="not">İlk 300 maç gösteriliyor.</p>` : ""}</div>`;
  $("#filtreKaldir")?.addEventListener("click", () => { S.macFiltre = null; maclarCiz(); });
  const ss = $("#sonucSec");
  if (ss) {
    if (f?.tur === "sonuc") ss.value = f.deger;
    ss.addEventListener("change", () => { S.macFiltre = ss.value ? { tur: "sonuc", deger: ss.value } : null; maclarCiz(); });
  }
  $("#maclar").querySelectorAll("button[data-ac]").forEach((b) => b.addEventListener("click", () => {
    const m = S.maclar.find((x) => x.id === b.dataset.ac) || S.tumMaclar.find((x) => x.id === b.dataset.ac);
    if (m) tekMacAc(m);
  }));
}

// ---------- Motor ----------
function motorAl() {
  if (!S.motor) {
    const adres = UZANTI ? chrome.runtime.getURL("motor/stockfish-19-lite-single.js") : "motor/stockfish-19-lite-single.js";
    S.motor = new Motor(adres);
  }
  return S.motor;
}

async function analizGetir(mac, derinlik, ilerleme) {
  const anahtar = `analiz:${mac.id}:${derinlik}`;
  if (S.analizler.has(mac.id) && S.analizler.get(mac.id).derinlik >= derinlik) return S.analizler.get(mac.id);
  let a = mac.id && !mac.id.startsWith("pgn-") ? await depo.al(anahtar) : null;
  if (!a) {
    motorAl().yeniOyun();
    a = await maciAnalizEt(mac.pgn, mac.renk, motorAl(), { derinlik, ilerleme });
    a.derinlik = derinlik;
    if (mac.id && !mac.id.startsWith("pgn-")) await depo.koy(anahtar, a);
  }
  S.analizler.set(mac.id, a);
  return a;
}

function motorSekmesiCiz() {
  const analizli = S.maclar.filter((m) => S.analizler.has(m.id));
  $("#motor").innerHTML = `
    <div class="kart"><h2>Son maçlarını Stockfish ile analiz et</h2>
      <p class="not">Her hamle, bilgisayarında çalışan Stockfish 19 ile değerlendirilir. Derinlik arttıkça sonuç daha doğru olur ama süre uzar. Analiz edilen maçlar kaydedilir, tekrar hesaplanmaz.</p>
      <div class="filtre">
        <label>Maç sayısı <select id="topluSayi"><option>5</option><option selected>10</option><option>20</option><option>50</option></select></label>
        <label>Derinlik <select id="derinlik"><option value="10">10 (hızlı)</option><option value="12" selected>12 (dengeli)</option><option value="14">14</option><option value="16">16 (yavaş)</option></select></label>
        <button class="ana" id="topluBasla">Analize başla</button>
        <button id="topluDur" hidden>Durdur</button>
      </div>
      <div class="ilerleme"><i id="topluCubuk"></i></div>
      <div id="topluDurum" class="not"></div>
    </div>
    <div id="topluSonuc">${analizli.length ? topluOzetHtml(analizli) : ""}</div>`;
  $("#topluBasla").addEventListener("click", topluAnaliz);
  $("#topluDur").addEventListener("click", () => { S.durdur = true; });
  baglaKritikler($("#topluSonuc"));
}

async function topluAnaliz() {
  const sayi = +$("#topluSayi").value, derinlik = +$("#derinlik").value;
  const hedef = [...S.maclar].reverse().slice(0, sayi);
  S.durdur = false;
  $("#topluBasla").disabled = true; $("#topluDur").hidden = false;
  try {
    for (let i = 0; i < hedef.length && !S.durdur; i++) {
      const m = hedef[i];
      await analizGetir(m, derinlik, (a, b) => {
        $("#topluDurum").textContent = `Maç ${i + 1}/${hedef.length}: ${m.rakip} ile — pozisyon ${a}/${b}`;
        $("#topluCubuk").style.width = ((i + a / b) / hedef.length) * 100 + "%";
      });
      const bitti = hedef.slice(0, i + 1);
      $("#topluSonuc").innerHTML = topluOzetHtml(bitti);
      baglaKritikler($("#topluSonuc"));
    }
    $("#topluDurum").textContent = S.durdur ? "Durduruldu. Bitmiş maçların sonuçları aşağıda." : "Analiz bitti.";
    $("#topluCubuk").style.width = "100%";
  } catch (h) {
    $("#topluDurum").textContent = "Analiz sırasında hata: " + h.message;
  } finally {
    $("#topluBasla").disabled = false; $("#topluDur").hidden = true;
    maclarCiz();
  }
}

function topluOzetHtml(maclar) {
  const liste = maclar.map((m) => ({ m, a: S.analizler.get(m.id) })).filter((x) => x.a);
  if (!liste.length) return "";
  const n = liste.length;
  const top = (f) => liste.reduce((t, x) => t + f(x), 0);
  const ort = (f) => top(f) / n;
  const evreler = ["acilis", "ortaoyun", "oyunsonu"].map((e) => {
    const l = liste.filter((x) => x.a.benim.evreler[e].hamle);
    const hamle = top((x) => x.a.benim.evreler[e].hamle);
    const dog = hamle ? liste.reduce((t, x) => t + (x.a.benim.evreler[e].dogruluk || 0) * x.a.benim.evreler[e].hamle, 0) / hamle : null;
    return { e, hamle, dog, hata: top((x) => x.a.benim.evreler[e].hata), mac: l.length };
  });
  const enZayif = evreler.filter((x) => x.hamle >= 10).sort((a, b) => a.dog - b.dog)[0];

  // Açılışa göre doğruluk
  const acilis = new Map();
  for (const x of liste) {
    const k = x.m.acilisAilesi + " (" + x.m.renk + ")";
    if (!acilis.has(k)) acilis.set(k, []);
    acilis.get(k).push(x.a.benim.dogruluk);
  }
  const acilisSatir = [...acilis.entries()].map(([k, v]) => ({ k, n: v.length, d: v.reduce((a, b) => a + b, 0) / v.length })).sort((a, b) => a.d - b.d);

  const kritik = liste.flatMap((x) => x.a.kritikler.filter((h) => h.sinif === "buyukHata").map((h) => ({ ...h, mac: x.m })))
    .sort((a, b) => b.kayip - a.kayip).slice(0, 12);

  return `
  <div class="kart"><h2>${n} maçın motor özeti</h2>
    <div class="sayilar">
      <div class="sayi"><b>${ondalik(ort((x) => x.a.benim.dogruluk))}</b><span>ortalama doğruluğun</span></div>
      <div class="sayi"><b>${ondalik(ort((x) => x.a.rakip.dogruluk))}</b><span>rakiplerin ortalaması</span></div>
      <div class="sayi"><b style="color:${SINIF.buyukHata.renk}">${ondalik(ort((x) => x.a.benim.sayac.buyukHata))}</b><span>maç başına büyük hata</span></div>
      <div class="sayi"><b style="color:${SINIF.hata.renk}">${ondalik(ort((x) => x.a.benim.sayac.hata))}</b><span>maç başına hata</span></div>
      <div class="sayi"><b style="color:${SINIF.belirsiz.renk}">${ondalik(ort((x) => x.a.benim.sayac.belirsiz))}</b><span>maç başına belirsizlik</span></div>
      <div class="sayi"><b>${top((x) => x.a.benim.kacanFirsat)}</b><span>kazanırken kaçan pozisyon</span></div>
    </div>
    ${enZayif ? `<p>En zayıf evren <b>${EVRE_ADI[enZayif.e]}</b> (doğruluk ${ondalik(enZayif.dog)}).</p>` : ""}
  </div>
  <div class="izgara">
    <div class="kart"><h2>Oyunun evresine göre</h2>
      <table><thead><tr><th>Evre</th><th class="say">Hamlen</th><th class="say">Doğruluk</th><th class="say">Hata + büyük hata</th></tr></thead><tbody>
      ${evreler.map((x) => `<tr><td>${EVRE_ADI[x.e]}</td><td class="say">${x.hamle}</td><td class="say">${ondalik(x.dog)}</td><td class="say">${x.hata}</td></tr>`).join("")}
      </tbody></table>
      <p class="not">Açılış: ilk 12 hamle. Oyun sonu: vezir, kale ve hafif taşların toplamı azaldığında.</p></div>
    <div class="kart"><h2>Açılışa göre doğruluk</h2>
      <table><thead><tr><th>Açılış</th><th class="say">Maç</th><th class="say">Doğruluk</th></tr></thead><tbody>
      ${acilisSatir.map((x) => `<tr><td>${esc(x.k)}</td><td class="say">${x.n}</td><td class="say">${ondalik(x.d)}</td></tr>`).join("")}
      </tbody></table></div>
  </div>
  ${kritik.length ? `<div class="kart"><h2>En pahalı büyük hataların</h2>
    <table><thead><tr><th>Maç</th><th>Hamle</th><th>Daha iyisi</th><th class="say">Kazanma şansı kaybı</th><th></th></tr></thead><tbody>
    ${kritik.map((h) => `<tr><td>${esc(h.mac.rakip)} <span class="not">${tarihYaz(h.mac.tarih)}</span></td>
      <td>${h.no}${h.renk === "beyaz" ? "." : "..."} ${esc(h.san)} <span class="not">${EVRE_ADI[h.evre]}</span></td>
      <td>${esc(h.enIyiSan || "–")}</td><td class="say">${ondalik(h.kayip, 0)} puan</td>
      <td><button data-kritik="${esc(h.mac.id)}" data-yarim="${h.yarimHamle}">Tahtada göster</button></td></tr>`).join("")}
    </tbody></table></div>` : ""}`;
}

function baglaKritikler(kok) {
  kok.querySelectorAll("button[data-kritik]").forEach((b) => b.addEventListener("click", () => {
    const m = S.maclar.find((x) => x.id === b.dataset.kritik);
    if (m) tekMacAc(m, +b.dataset.yarim + 1);
  }));
}

// ---------- Tek maç görünümü ----------
const TAS_ADI = { wk: "Beyaz şah", wq: "Beyaz vezir", wr: "Beyaz kale", wb: "Beyaz fil", wn: "Beyaz at", wp: "Beyaz piyon",
  bk: "Siyah şah", bq: "Siyah vezir", br: "Siyah kale", bb: "Siyah fil", bn: "Siyah at", bp: "Siyah piyon" };

async function tekMacAc(mac, konum = 0) {
  S.tekMac = { mac, analiz: S.analizler.get(mac.id) || null, konum };
  sekmeAc("tekMac");
  tekMacCiz();
  if (!S.tekMac.analiz) {
    const derinlik = +($("#derinlik")?.value || 12);
    try {
      const a = await analizGetir(mac, derinlik, (x, y) => {
        const c = $("#tekCubuk"); if (c) c.style.width = (x / y) * 100 + "%";
        const d = $("#tekDurum"); if (d) d.textContent = `Stockfish değerlendiriyor… ${x}/${y} pozisyon`;
      });
      if (S.tekMac?.mac === mac) { S.tekMac.analiz = a; tekMacCiz(); }
      maclarCiz();
    } catch (h) {
      const d = $("#tekDurum"); if (d) d.textContent = "Analiz yapılamadı: " + h.message;
    }
  }
}

function tekMacCiz() {
  const { mac, analiz } = S.tekMac;
  const sonucMetni = mac.sonuc === "G" ? "Kazandın" : mac.sonuc === "B" ? "Berabere" : "Kaybettin";
  $("#tekMac").innerHTML = `
    <div class="filtre"><button id="geri">← Geri</button>
      <b>${esc(mac.renk === "beyaz" ? S.kullanici || "Sen" : mac.rakip)}</b> – <b>${esc(mac.renk === "beyaz" ? mac.rakip : S.kullanici || "Sen")}</b>
      <span class="etiket ${mac.sonuc}">${sonucMetni}</span>
      <span class="not">${mac.tarih ? tarihYaz(mac.tarih) : ""} · ${esc(mac.zamanMetni || "")} · ${esc(mac.acilis)}</span>
      ${mac.url ? `<a href="${esc(mac.url)}" target="_blank" rel="noopener">chess.com'da aç</a>` : ""}</div>
    <div class="macDuzen">
      <div>
        <div class="tahtaKap"><div class="degerCubugu" id="degerCubugu"><div class="beyazKisim" id="beyazKisim"></div><span id="degerYazi"></span></div><div class="tahta" id="tahta"></div></div>
        <div class="gezinti"><button data-git="bas" title="Başa">⏮</button><button data-git="geri" title="Önceki (←)">◀</button><button data-git="ileri" title="Sonraki (→)">▶</button><button data-git="son" title="Sona">⏭</button><button id="cevir" title="Tahtayı çevir">⇅</button></div>
        <div class="hamleBilgi" id="hamleBilgi"></div>
      </div>
      <div>
        ${analiz ? tekMacOzetHtml(analiz) : `<div class="kart"><h2>Analiz ediliyor</h2><div class="ilerleme"><i id="tekCubuk"></i></div><div id="tekDurum" class="not">Stockfish yükleniyor…</div></div>`}
        <div class="kart"><h2>Hamleler</h2><div class="hamleListesi" id="hamleListesi"></div></div>
      </div>
    </div>`;
  $("#geri").addEventListener("click", () => sekmeAc(S.oncekiSekme || "maclar"));
  $("#cevir").addEventListener("click", () => { S.tekMac.cevrik = !S.tekMac.cevrik; tahtaCiz(); });
  $("#tekMac").querySelectorAll("[data-git]").forEach((b) => b.addEventListener("click", () => git(b.dataset.git)));
  const g = $("#degerGrafigi");
  if (g) g.addEventListener("click", (e) => {
    const r = g.getBoundingClientRect();
    const n = S.tekMac.analiz.puanlar.length - 1;
    S.tekMac.konum = Math.max(0, Math.min(n, Math.round(((e.clientX - r.left) / r.width) * n)));
    tahtaCiz();
  });
  $("#tekMac").querySelectorAll("button[data-yarim]").forEach((b) => b.addEventListener("click", () => { S.tekMac.konum = +b.dataset.yarim + 1; tahtaCiz(); }));
  hamleListesiCiz();
  tahtaCiz();
}

function hamleSayilari(mac) {
  // Analiz yoksa da tahtayı göstermek için pozisyonları PGN'den üret
  if (S.tekMac.fenler && S.tekMac.fenMac === mac) return S.tekMac.fenler;
  const c = new Chess();
  c.loadPgn(mac.pgn);
  const gecmis = c.history({ verbose: true });
  const fenler = [gecmis.length ? gecmis[0].before : c.fen()];
  const sanlar = [];
  for (const h of gecmis) { fenler.push(h.after); sanlar.push(h); }
  S.tekMac.fenler = { fenler, hamleler: sanlar };
  S.tekMac.fenMac = mac;
  return S.tekMac.fenler;
}

function tekMacOzetHtml(a) {
  const say = (o) => Object.entries(SINIF).map(([k, v]) => `<span style="color:${v.renk}"><b>${o.sayac[k] || 0}</b> ${v.ad}</span>`).join("");
  return `<div class="kart">
    <h2>Değerlendirme</h2>
    <svg class="grafik" id="degerGrafigi" viewBox="0 0 600 120" preserveAspectRatio="none">${degerGrafigiSvg(a)}</svg>
    <div class="sayilar" style="margin-top:10px">
      <div class="sayi"><b>${ondalik(a.benim.dogruluk)}</b><span>senin doğruluğun</span></div>
      <div class="sayi"><b>${ondalik(a.rakip.dogruluk)}</b><span>rakibin doğruluğu</span></div>
      ${["acilis", "ortaoyun", "oyunsonu"].filter((e) => a.benim.evreler[e].hamle).map((e) => `<div class="sayi"><b>${ondalik(a.benim.evreler[e].dogruluk)}</b><span>${EVRE_ADI[e]} (${a.benim.evreler[e].hamle} hamle)</span></div>`).join("")}
    </div>
    <h3>Senin hamlelerin</h3><div class="sinifSay">${say(a.benim)}</div>
    <h3>Rakibin hamleleri</h3><div class="sinifSay">${say(a.rakip)}</div>
    ${a.kritikler.length ? `<h3>Kritik anlar</h3><table><tbody>${a.kritikler.slice(0, 6).map((h) => `<tr>
      <td><span class="isaret" style="color:${SINIF[h.sinif].renk}">${SINIF[h.sinif].isaret}</span> ${h.no}${h.renk === "beyaz" ? "." : "..."} ${esc(h.san)}</td>
      <td>Daha iyisi: <b>${esc(h.enIyiSan || "–")}</b></td><td class="say">−${ondalik(h.kayip, 0)} puan</td>
      <td><button data-yarim="${h.yarimHamle}">Göster</button></td></tr>`).join("")}</tbody></table>
      <p class="not">Puan: hamleden önceki ve sonraki kazanma şansı farkı (100 üzerinden).</p>` : `<p>Bu maçta hata ya da büyük hata yapmadın.</p>`}
  </div>`;
}

function degerGrafigiSvg(a) {
  const n = a.puanlar.length - 1 || 1;
  const x = (i) => (i / n) * 600;
  const y = (cp) => 120 - (kazanmaYuzdesi(cp) / 100) * 120;
  const ust = a.puanlar.map((p, i) => `${x(i).toFixed(1)},${y(p).toFixed(1)}`).join(" ");
  const alan = `0,120 ${ust} 600,120`;
  const noktalar = a.hamleler.filter((h) => h.benim && (h.sinif === "buyukHata" || h.sinif === "hata"))
    .map((h) => `<circle cx="${x(h.yarimHamle + 1)}" cy="${y(h.puan)}" r="4" fill="${SINIF[h.sinif].renk}" vector-effect="non-scaling-stroke"/>`).join("");
  return `<rect width="600" height="120" fill="#3a3835"/><polygon points="${alan}" fill="#f2f2f2"/>
    <line x1="0" x2="600" y1="60" y2="60" stroke="#888" stroke-dasharray="4 4" vector-effect="non-scaling-stroke"/>
    ${noktalar}<line id="grafikImlec" x1="0" x2="0" y1="0" y2="120" stroke="${SINIF.enIyi.renk}" stroke-width="2" vector-effect="non-scaling-stroke"/>`;
}

function hamleListesiCiz() {
  const { mac, analiz } = S.tekMac;
  const liste = analiz ? analiz.hamleler : hamleSayilari(mac).hamleler.map((h, i) => ({ san: h.san, yarimHamle: i, no: Math.floor(i / 2) + 1 }));
  let html = "";
  for (let i = 0; i < liste.length; i += 2) {
    html += `<div class="no">${liste[i].no}.</div>`;
    for (const h of [liste[i], liste[i + 1]]) {
      if (!h) { html += "<div></div>"; continue; }
      const s = h.sinif ? SINIF[h.sinif] : null;
      html += `<button data-hamle="${h.yarimHamle}" title="${s ? esc(s.ad) : ""}">${s ? `<span class="isaret" style="color:${s.renk}">${s.isaret}</span>` : ""}${esc(h.san)}</button>`;
    }
  }
  const kap = $("#hamleListesi");
  kap.innerHTML = html;
  kap.querySelectorAll("button[data-hamle]").forEach((b) => b.addEventListener("click", () => { S.tekMac.konum = +b.dataset.hamle + 1; tahtaCiz(); }));
}

function git(yon) {
  const t = S.tekMac; if (!t) return;
  const n = t.analiz ? t.analiz.hamleler.length : hamleSayilari(t.mac).hamleler.length;
  if (yon === "bas") t.konum = 0;
  if (yon === "son") t.konum = n;
  if (yon === "geri") t.konum = Math.max(0, t.konum - 1);
  if (yon === "ileri") t.konum = Math.min(n, t.konum + 1);
  tahtaCiz();
}

function puanYaz(cp) {
  if (Math.abs(cp) >= 9000) {
    const m = Math.max(0, Math.round((10000 - Math.abs(cp)) / 10));
    return (cp > 0 ? "" : "-") + "M" + m;
  }
  return (cp > 0 ? "+" : "") + (cp / 100).toFixed(1);
}

function tahtaCiz() {
  const t = S.tekMac;
  const { fenler, hamleler: ham } = hamleSayilari(t.mac);
  const konum = Math.min(t.konum, fenler.length - 1);
  t.konum = konum;
  const fen = fenler[konum];
  const tahta = new Chess(fen).board();
  const son = konum > 0 ? ham[konum - 1] : null;
  const a = t.analiz;
  const sonrakiAnaliz = a && konum < a.hamleler.length ? a.hamleler[konum] : null; // bu pozisyondan oynanan hamle
  const buHamle = a && konum > 0 ? a.hamleler[konum - 1] : null;
  // Önerilen hamle: oynanan hamle hata ise, hamleden önceki pozisyonda en iyisi
  const oneri = buHamle && ["hata", "buyukHata", "belirsiz"].includes(buHamle.sinif) && buHamle.enIyiUci ? buHamle.enIyiUci : null;
  const cevrik = t.cevrik ?? t.mac.renk === "siyah";
  const satirlar = cevrik ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  const sutunlar = cevrik ? [7, 6, 5, 4, 3, 2, 1, 0] : [0, 1, 2, 3, 4, 5, 6, 7];
  let html = "";
  // Öneriyi gösterirken hamleden önceki pozisyonu ve en iyi hamleyi işaretle
  const gosterFen = oneri ? fenler[konum - 1] : fen;
  const gosterTahta = oneri ? new Chess(gosterFen).board() : tahta;
  for (const r of satirlar) {
    for (const c of sutunlar) {
      const kare = "abcdefgh"[c] + (8 - r);
      const tas = gosterTahta[r][c];
      const koyu = (r + c) % 2 === 1;
      const sonMu = son && (son.from === kare || son.to === kare); // oynanan hamle: öneri gösterilirken de sarı
      const oneriMi = oneri && (oneri.slice(0, 2) === kare || oneri.slice(2, 4) === kare);
      html += `<div class="kare ${koyu ? "k" : "a"}${oneriMi ? " oneri" : sonMu ? " son" : ""}">`;
      if (c === sutunlar[0]) html += `<span class="koord s">${8 - r}</span>`;
      if (r === satirlar[7]) html += `<span class="koord h">${"abcdefgh"[c]}</span>`;
      if (tas) html += `<span class="tas ${tas.color}${tas.type}" role="img" aria-label="${TAS_ADI[tas.color + tas.type]}"></span>`;
      html += `</div>`;
    }
  }
  $("#tahta").innerHTML = html;

  // Değer çubuğu
  const cp = a ? a.puanlar[konum] : 0;
  const w = a ? kazanmaYuzdesi(cp) : 50;
  $("#beyazKisim").style.height = w + "%";
  $("#degerCubugu").style.transform = cevrik ? "rotate(180deg)" : "";
  $("#degerYazi").textContent = a ? puanYaz(cp) : "";
  $("#degerYazi").style.cssText = cevrik ? "top:2px;transform:rotate(180deg)" : (w > 50 ? "bottom:2px" : "top:2px");

  // Bilgi satırı
  let bilgi = konum === 0 ? "Başlangıç pozisyonu" : `${buHamle ? buHamle.no : Math.ceil(konum / 2)}${konum % 2 ? "." : "..."} ${esc(son?.san || "")}`;
  if (buHamle) {
    const s = SINIF[buHamle.sinif];
    bilgi += ` — <b style="color:${s.renk}">${s.ad}</b> <span class="not">(${puanYaz(buHamle.puan)})</span>`;
    if (oneri) bilgi += `<br>Daha iyisi <b>${esc(buHamle.enIyiSan)}</b> idi . Tahtada hamleden önceki pozisyon var: sarı kareler oynanan hamle, mavi kareler daha iyisi.`;
  }
  if (!buHamle && sonrakiAnaliz && konum === 0) bilgi += "";
  $("#hamleBilgi").innerHTML = bilgi;

  // Liste seçimi ve grafik imleci
  document.querySelectorAll("#hamleListesi button").forEach((b) => b.classList.toggle("secili", +b.dataset.hamle === konum - 1));
  // Sayfayı kaydırmadan, yalnızca hamle listesinin kendi içinde seçili hamleyi görünür tut
  const liste = document.getElementById("hamleListesi");
  const secili = liste && liste.querySelector("button.secili");
  if (secili && liste.scrollHeight > liste.clientHeight) {
    const ust = secili.offsetTop - liste.offsetTop;
    if (ust < liste.scrollTop) liste.scrollTop = ust;
    else if (ust + secili.offsetHeight > liste.scrollTop + liste.clientHeight) liste.scrollTop = ust + secili.offsetHeight - liste.clientHeight;
  }
  const im = document.getElementById("grafikImlec");
  if (im && a) { const xx = (konum / (a.puanlar.length - 1 || 1)) * 600; im.setAttribute("x1", xx); im.setAttribute("x2", xx); }
}

document.addEventListener("keydown", (e) => {
  if ($("#tekMac").hidden || ["INPUT", "TEXTAREA", "SELECT"].includes(document.activeElement?.tagName)) return;
  if (e.key === "ArrowLeft") { git("geri"); e.preventDefault(); }
  if (e.key === "ArrowRight") { git("ileri"); e.preventDefault(); }
  if (e.key === "Home") git("bas");
  if (e.key === "End") git("son");
});

// ---------- PGN yapıştırma ----------
function pgnAnaliz() {
  const pgn = $("#pgnKutusu").value.trim();
  if (!pgn) return;
  try { new Chess().loadPgn(pgn); } catch { durum("PGN okunamadı. Tam PGN metnini yapıştırdığından emin ol.", true); return; }
  const baslik = (k) => (pgn.match(new RegExp('\\[' + k + ' "([^"]*)"\\]')) || [])[1] || "";
  const renk = $("#pgnRenk").value;
  const mac = {
    id: "pgn-" + Date.now(), pgn, renk, sonuc: "B", neden: "", tarih: null, url: baslik("Link") || "",
    rakip: renk === "beyaz" ? baslik("Black") || "Rakip" : baslik("White") || "Rakip",
    acilis: baslik("Opening") || baslik("ECO") || "", zamanMetni: baslik("TimeControl"),
  };
  const r = baslik("Result");
  if (r === "1-0") mac.sonuc = renk === "beyaz" ? "G" : "M";
  if (r === "0-1") mac.sonuc = renk === "siyah" ? "G" : "M";
  $("#bos").hidden = true;
  tekMacAc(mac);
}

// ---------- Başlangıç ----------
async function basla() {
  document.querySelectorAll("#sekmeler button").forEach((b) => b.addEventListener("click", () => sekmeAc(b.dataset.sekme)));
  $("#form").addEventListener("submit", getir);
  $("#zamanFiltre").addEventListener("change", () => { if (S.tumMaclar.length) { filtreUygula(); hepsiniCiz(); } });
  $("#sadecePuanli").addEventListener("change", () => { if (S.tumMaclar.length) { filtreUygula(); hepsiniCiz(); } });
  $("#pgnAnaliz").addEventListener("click", pgnAnaliz);
  $("#linkAc").addEventListener("click", () => macLinkiAc($("#macLinki").value.trim()));

  const ayar = (await depo.al("ayarlar")) || {};
  const p = new URLSearchParams(location.search);
  const kullanici = ayar.kullanici || p.get("kullanici") || "";
  if (kullanici) $("#kullanici").value = kullanici;
  if (ayar.donem) $("#donem").value = ayar.donem;
  if (ayar.zaman != null) $("#zamanFiltre").value = ayar.zaman;
  if (ayar.puanli) $("#sadecePuanli").checked = true;

  // chess.com maç sayfasındaki düğmeden gelindiyse o maçı bul ve aç
  const oyun = p.get("oyun");
  if (oyun) await macLinkiAc(oyun, kullanici);

  // Web sürümünde: çevrimdışı açılış ve ana ekrana ekleme için
  if (!UZANTI && "serviceWorker" in navigator && location.protocol === "https:") {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  }
}

// chess.com maç linkinden (…/game/live/123 gibi) maçı bulup açar.
async function macLinkiAc(link, kullanici) {
  const m = String(link).match(/\/game\/(?:live|daily)\/(\d+)|^(\d+)$/);
  if (!m) { durum("Bu bir chess.com maç linki gibi görünmüyor. Örnek: https://www.chess.com/game/live/123456789", true); return; }
  const id = m[1] || m[2];
  kullanici = kullanici || $("#kullanici").value.trim();
  if (!kullanici) { durum("Bu maçı bulabilmem için önce chess.com kullanıcı adını yaz.", true); return; }
  $("#kullanici").value = kullanici;
  try {
    const oyunlar = await arsivleriGetir(kullanici, 0, { sonrakiIcin: (o) => o.some((g) => (g.url || "").endsWith("/" + id)) });
    const bulunan = oyunlar.find((g) => (g.url || "").endsWith("/" + id));
    if (!bulunan) { durum("Bu maç " + kullanici + " hesabının maçları arasında bulunamadı. Maç yeni bittiyse birkaç dakika sonra tekrar dene.", true); return; }
    const mac = maclariHazirla([bulunan], kullanici, { sadeceStandart: false })[0];
    if (!mac) { durum("Bu maç " + kullanici + " hesabına ait değil.", true); return; }
    S.kullanici = kullanici;
    S.tumMaclar = maclariHazirla(oyunlar, kullanici);
    filtreUygula();
    durum("Maç bulundu.");
    $("#sekmeler").hidden = false; $("#bos").hidden = true;
    hepsiniCiz();
    tekMacAc(mac);
  } catch (h) {
    durum(h.message === "bulunamadi" ? `“${kullanici}” adında bir chess.com kullanıcısı bulunamadı.` : "Maç getirilemedi: " + h.message, true);
  }
}

basla();
