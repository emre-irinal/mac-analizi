// Stockfish'i (WASM, tek iş parçacıklı lite sürüm) bir Web Worker içinde çalıştırır.
export class Motor {
  constructor(adres) {
    this.isci = new Worker(adres);
    this.dinleyici = null;
    this.isci.onmessage = (e) => { if (this.dinleyici) this.dinleyici(String(e.data)); };
    this.hazir = this._bekle("uci", (s) => s === "uciok").then(() => this._bekle("isready", (s) => s === "readyok"));
    this.kuyruk = Promise.resolve();
  }

  _bekle(komut, bitti) {
    return new Promise((coz) => {
      this.dinleyici = (satir) => { if (bitti(satir)) { this.dinleyici = null; coz(); } };
      this.isci.postMessage(komut);
    });
  }

  // fen pozisyonunu verilen derinlikte değerlendirir. Puan sırası gelen taraf açısındandır.
  degerlendir(fen, derinlik = 12) {
    const is = this.kuyruk.then(() => this.hazir).then(() => new Promise((coz) => {
      let son = { cp: 0, mat: null, enIyi: null };
      this.dinleyici = (satir) => {
        if (satir.startsWith("info") && satir.includes(" score ") && !satir.includes(" multipv 2")) {
          const cp = satir.match(/score cp (-?\d+)/);
          const mat = satir.match(/score mate (-?\d+)/);
          if (cp) son = { ...son, cp: +cp[1], mat: null };
          if (mat) son = { ...son, cp: null, mat: +mat[1] };
          const pv = satir.match(/ pv (\S+)/);
          if (pv) son.enIyi = pv[1];
        } else if (satir.startsWith("bestmove")) {
          const b = satir.split(" ")[1];
          if (b && b !== "(none)") son.enIyi = b;
          this.dinleyici = null;
          coz(son);
        }
      };
      this.isci.postMessage("position fen " + fen);
      this.isci.postMessage("go depth " + derinlik);
    }));
    this.kuyruk = is.catch(() => {});
    return is;
  }

  yeniOyun() { this.isci.postMessage("ucinewgame"); }
  kapat() { this.isci.terminate(); }
}
