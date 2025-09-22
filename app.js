// --------- CONFIG -----------
const COINGECKO = { ETH: "ethereum", BTC: "bitcoin", BNB: "binancecoin" };
const FAUCET_AMOUNT = 10000;
const SUPPORTED_TOKENS = ["FUSD", "ETH", "BTC", "BNB"];

// DOM
const connectBtn = document.getElementById("connectBtn");
const claimFaucetBtn = document.getElementById("claimFaucet");
const addrShortEl = document.getElementById("addrShort");
const fusdTop = document.getElementById("fusdTop");
const ethTop = document.getElementById("ethTop");
const btcTop = document.getElementById("btcTop");
const bnbTop = document.getElementById("bnbTop");

const pairToken = document.getElementById("pairToken");
const fromTokenSelect = document.getElementById("fromTokenSelect");
const toTokenSelect = document.getElementById("toTokenSelect");
const fromAmount = document.getElementById("fromAmount");
const toAmount = document.getElementById("toAmount");
const maxFrom = document.getElementById("maxFrom");
const swapBtn = document.getElementById("swapBtn");
const swapRateEl = document.getElementById("swapRate");
const txLog = document.getElementById("txLog");
const marketPriceEl = document.getElementById("marketPrice");
const marketChangeEl = document.getElementById("marketChange");
const marketPairEl = document.getElementById("marketPair");

const walletModal = document.getElementById("walletModal");
const wmMeta = document.getElementById("wmMeta");
const wmRabby = document.getElementById("wmRabby");
const wmOKX = document.getElementById("wmOKX");
const wmWC = document.getElementById("wmWalletConnect");
const wmPhantom = document.getElementById("wmPhantom");
const wmClose = document.getElementById("wmClose");

let provider = null; // ethers BrowserProvider or WalletConnect provider
let signer = null;
let connectedAddress = null;
let balances = { FUSD: 0, ETH: 0, BTC: 0, BNB: 0 };
let lastPrices = {}; // coingecko caches

// --------- UTIL storage keys -----------
const keyFor = (addr) => `fluent_balances_${addr.toLowerCase()}`;
const faucetKey = (addr) => `fluent_faucet_${addr.toLowerCase()}`;

// --------- TradingView init -----------
function initTV(symbol = "COINBASE:ETHUSD") {
  try {
    document.getElementById("tv_chart_container").innerHTML = "";
    new TradingView.widget({
      container_id: "tv_chart_container",
      autosize: true,
      symbol,
      interval: "60",
      timezone: "Etc/UTC",
      theme: "dark",
      style: "1",
      locale: "en",
      toolbar_bg: "#0b0b1a",
      hide_side_toolbar: false,
      allow_symbol_change: true,
    });
  } catch (e) {
    console.warn("TV failed", e);
  }
}

// map token to TradingView symbol
function tvForToken(t) {
  if (t === "ETH") return "COINBASE:ETHUSD";
  if (t === "BTC") return "COINBASE:BTCUSD";
  if (t === "BNB") return "BINANCE:BNBUSD";
  return "COINBASE:ETHUSD";
}

// --------- Price helpers (CoinGecko) -----------
async function fetchPrice(token) {
  const id = COINGECKO[token];
  if (!id) return { price: 0, change: 0 };
  if (lastPrices[id]) return lastPrices[id];
  try {
    const r = await fetch(
      `https://api.coingecko.com/api/v3/simple/price?ids=${id}&vs_currencies=usd&include_24hr_change=true`
    );
    const j = await r.json();
    const price = j[id].usd || 0;
    const change = j[id].usd_24h_change || 0;
    lastPrices[id] = { price, change };
    return { price, change };
  } catch (e) {
    console.warn("price fetch err", e);
    return { price: 0, change: 0 };
  }
}

// update market header
async function updateMarketHeader(token) {
  const p = await fetchPrice(token);
  marketPriceEl.textContent = `$${(p.price || 0).toLocaleString(undefined, {
    maximumFractionDigits: 2,
  })}`;
  marketChangeEl.textContent = `${p.change >= 0 ? "+" : ""}${(
    p.change || 0
  ).toFixed(2)}%`;
  marketChangeEl.style.color = p.change >= 0 ? "#8bf58b" : "#ff8b8b";
  marketPairEl.textContent = `${token} / FUSD`;
  swapRateEl.textContent = `1 ${token} ≈ $${(p.price || 0).toLocaleString(
    undefined,
    { maximumFractionDigits: 2 }
  )}`;
}

// --------- UI helpers -----------
function writeLog(msg) {
  const t = new Date().toLocaleTimeString();
  txLog.textContent = `[${t}] ${msg}\n` + txLog.textContent;
}

function updateTopBalancesUI() {
  fusdTop.textContent = Number(balances.FUSD || 0).toFixed(2);
  ethTop.textContent = Number(balances.ETH || 0).toFixed(6);
  btcTop.textContent = Number(balances.BTC || 0).toFixed(6);
  bnbTop.textContent = Number(balances.BNB || 0).toFixed(6);
}

// load/save local balances for address
function loadBalancesFor(addr) {
  if (!addr) return;
  const raw = localStorage.getItem(keyFor(addr));
  if (raw) {
    try {
      balances = JSON.parse(raw);
    } catch (e) {
      balances = { FUSD: 0, ETH: 0, BTC: 0, BNB: 0 };
    }
  } else {
    balances = { FUSD: 0, ETH: 0, BTC: 0, BNB: 0 };
    localStorage.setItem(keyFor(addr), JSON.stringify(balances));
  }
  updateTopBalancesUI();
}

function saveBalancesFor(addr) {
  if (!addr) return;
  localStorage.setItem(keyFor(addr), JSON.stringify(balances));
  updateTopBalancesUI();
}

// faucet
claimFaucetBtn.addEventListener("click", () => {
  if (!connectedAddress) {
    alert("Connect wallet first");
    return;
  }
  const k = faucetKey(connectedAddress);
  if (localStorage.getItem(k)) {
    alert("Faucet already claimed for this wallet");
    return;
  }
  balances.FUSD = (balances.FUSD || 0) + FAUCET_AMOUNT;
  saveBalancesFor(connectedAddress);
  localStorage.setItem(k, "1");
  writeLog(`Faucet: +${FAUCET_AMOUNT} FUSD`);
});

// --------- Populate token selects with logos ----------
function mkTokenHTML(token) {
  return `<img src="${token.toLowerCase()}.png" onerror="this.style.display='none'"/> <strong>${token}</strong>`;
}
function setupTokenSelectors() {
  fromTokenSelect.innerHTML =
    mkTokenHTML("FUSD") + ' <span class="caret">▾</span>';
  toTokenSelect.innerHTML =
    mkTokenHTML("ETH") + ' <span class="caret">▾</span>';
  const tokens = ["FUSD", "ETH", "BTC", "BNB"];
  fromTokenSelect.onclick = () =>
    showTokenMenu(fromTokenSelect, (t) => {
      fromTokenSelect.innerHTML =
        mkTokenHTML(t) + ' <span class="caret">▾</span>';
      updateAutoCalc();
    });
  toTokenSelect.onclick = () =>
    showTokenMenu(toTokenSelect, (t) => {
      toTokenSelect.innerHTML =
        mkTokenHTML(t) + ' <span class="caret">▾</span>';
      updateAutoCalc();
    });
  pairToken.onchange = () => {
    const t = pairToken.value;
    initTVForPair(t);
    updateMarketHeader(t);
  };
}

function showTokenMenu(targetEl, cb) {
  const menu = document.createElement("div");
  menu.className = "token-menu glass";
  ["FUSD", "ETH", "BTC", "BNB"].forEach((t) => {
    const btn = document.createElement("button");
    btn.className = "token-menu-btn";
    btn.innerHTML = mkTokenHTML(t);
    btn.onclick = () => {
      cb(t);
      menu.remove();
    };
    menu.appendChild(btn);
  });
  const rect = targetEl.getBoundingClientRect();
  menu.style.position = "fixed";
  menu.style.left = `${rect.left}px`;
  menu.style.top = `${rect.bottom + 8}px`;
  menu.style.zIndex = 9999;
  document.body.appendChild(menu);
  const remove = () => menu.remove();
  setTimeout(
    () => window.addEventListener("click", remove, { once: true }),
    10
  );
}

// auto calc toAmount
async function updateAutoCalc() {
  const fromToken = fromTokenSelect.textContent.trim().split(/\s+/)[0];
  const toToken = toTokenSelect.textContent.trim().split(/\s+/)[0];
  const amt = Number(fromAmount.value) || 0;
  if (!amt) {
    toAmount.value = "";
    return;
  }
  try {
    let token = fromToken === "FUSD" ? toToken : fromToken;
    if (token === "FUSD") {
      toAmount.value = "";
      return;
    }
    const p = await fetchPrice(token);
    if (fromToken === "FUSD") {
      const tokens = amt / p.price;
      toAmount.value = tokens ? tokens.toFixed(6) : "";
    } else {
      const fusd = amt * p.price;
      toAmount.value = fusd ? fusd.toFixed(2) : "";
    }
    swapRateEl.textContent = `1 ${token} ≈ $${(p.price || 0).toLocaleString(
      undefined,
      { maximumFractionDigits: 2 }
    )}`;
  } catch (e) {
    console.warn(e);
  }
}

// max button
maxFrom.addEventListener("click", () => {
  const from = fromTokenSelect.textContent.trim().split(/\s+/)[0];
  if (!connectedAddress) {
    alert("Connect wallet first");
    return;
  }
  const val = balances[from] || 0;
  fromAmount.value = from === "FUSD" ? val.toFixed(2) : val.toFixed(6);
  updateAutoCalc();
});

// swap action (mock)
swapBtn.addEventListener("click", async () => {
  if (!connectedAddress) {
    alert("Connect wallet first");
    return;
  }
  const from = fromTokenSelect.textContent.trim().split(/\s+/)[0];
  const to = toTokenSelect.textContent.trim().split(/\s+/)[0];
  const amt = Number(fromAmount.value);
  if (!from || !to || from === to || !amt || amt <= 0) {
    alert("Invalid swap");
    return;
  }
  if (from === "FUSD" && to !== "FUSD") {
    if (balances.FUSD < amt) {
      alert("Insufficient FUSD");
      return;
    }
    const p = await fetchPrice(to);
    const tokens = amt / p.price;
    balances.FUSD -= amt;
    balances[to] = (balances[to] || 0) + tokens;
    saveBalancesFor(connectedAddress);
    updateTopBalancesUI();
    writeLog(`Bought ${tokens.toFixed(6)} ${to} for $${amt.toFixed(2)}`);
  } else if (to === "FUSD" && from !== "FUSD") {
    if ((balances[from] || 0) < amt) {
      alert("Insufficient token");
      return;
    }
    const p = await fetchPrice(from);
    const fusd = amt * p.price;
    balances[from] -= amt;
    balances.FUSD = (balances.FUSD || 0) + fusd;
    saveBalancesFor(connectedAddress);
    updateTopBalancesUI();
    writeLog(`Sold ${amt.toFixed(6)} ${from} for $${fusd.toFixed(2)}`);
  } else {
    alert("Only swaps to/from FUSD in this demo.");
  }
});

// --------- Wallet connect flows (custom lightweight modal) ----------
connectBtn.addEventListener("click", () => {
  walletModal.classList.remove("hidden");
});

// helpers to detect injected wallets
function hasMetaMask() {
  return !!window.ethereum && !!window.ethereum.isMetaMask;
}
function hasRabby() {
  return !!window.ethereum && !!window.ethereum.isRabby;
}
function hasOKX() {
  return !!window.ethereum && !!window.ethereum.isOkxWallet;
}
function hasInjected() {
  return !!window.ethereum;
}
function hasPhantom() {
  return !!window.solana && !!window.solana.isPhantom;
}

// MetaMask / generic injected
wmMeta.addEventListener("click", async () => {
  try {
    if (!hasInjected()) {
      alert("No injected wallet found in browser");
      return;
    }
    await window.ethereum.request({ method: "eth_requestAccounts" });
    provider = new ethers.BrowserProvider(window.ethereum);
    signer = await provider.getSigner(); // ✅ fixed
    const addr = await signer.getAddress();
    onConnected(addr);
    walletModal.classList.add("hidden");
  } catch (e) {
    console.warn(e);
    alert("Failed to connect injected wallet");
  }
});
// Rabby
wmRabby.addEventListener("click", async () => {
  try {
    // Rabby extension injects window.rabby
    const rabby =
      window.rabby ||
      (window.ethereum && window.ethereum.isRabby ? window.ethereum : null);

    if (!rabby) {
      alert("❌ Rabby wallet not detected. Please install or enable it.");
      return;
    }

    await rabby.request({ method: "eth_requestAccounts" });

    // ethers is now defined since we loaded it in HTML
    provider = new ethers.BrowserProvider(rabby);
    signer = await provider.getSigner();
    const addr = await signer.getAddress();

    onConnected(addr);
    walletModal.classList.add("hidden");
  } catch (e) {
    console.warn("Rabby connection error:", e);
    alert("Failed to connect Rabby: " + e.message);
  }
});

// OKX Wallet
wmOKX.addEventListener("click", async () => {
  if (!hasOKX()) {
    alert("OKX wallet not detected");
    return;
  }
  try {
    await window.ethereum.request({ method: "eth_requestAccounts" });
    provider = new ethers.BrowserProvider(window.ethereum);
    signer = await provider.getSigner(); // ✅ fixed
    const addr = await signer.getAddress();
    onConnected(addr);
    walletModal.classList.add("hidden");
  } catch (e) {
    console.warn(e);
    alert("Failed to connect OKX");
  }
});

// WalletConnect
wmWC.addEventListener("click", async () => {
  try {
    const WCProvider = window.WalletConnectProvider.default;
    const wc = new WCProvider({
      rpc: { 1: "https://cloudflare-eth.com" },
      chainId: 1,
    });
    await wc.enable();
    provider = new ethers.BrowserProvider(wc);
    signer = await provider.getSigner(); // ✅ fixed
    const addr = await signer.getAddress();
    onConnected(addr);
    walletModal.classList.add("hidden");
  } catch (e) {
    console.warn(e);
    alert("WalletConnect failed or cancelled");
  }
});

// Phantom (Solana) - mock
wmPhantom.addEventListener("click", async () => {
  if (!hasPhantom()) {
    alert("Phantom not found");
    return;
  }
  try {
    const resp = await window.solana.connect();
    const addr = resp.publicKey.toString();
    onConnected(addr, { solana: true });
    walletModal.classList.add("hidden");
  } catch (e) {
    console.warn(e);
    alert("Phantom connect failed");
  }
});

wmClose.addEventListener("click", () => walletModal.classList.add("hidden"));

// On connected
function onConnected(addr, opts = {}) {
  connectedAddress = addr.toLowerCase ? addr.toLowerCase() : addr;
  addrShortEl.textContent =
    connectedAddress.length > 12
      ? `${connectedAddress.slice(0, 6)}...${connectedAddress.slice(-4)}`
      : connectedAddress;
  loadBalancesFor(connectedAddress);
  if (provider && !opts.solana) {
    (async () => {
      try {
        const bal = await provider.getBalance(connectedAddress);
        balances.ETH = Number(ethers.formatEther(bal));
      } catch (e) {
        console.warn("eth read failed", e);
      }
      saveBalancesFor(connectedAddress);
      updateTopBalancesUI();
    })();
  } else {
    updateTopBalancesUI();
  }
  writeLog(
    "Connected " +
      (connectedAddress.slice
        ? connectedAddress.slice(0, 10)
        : connectedAddress)
  );
  connectBtn.textContent = "Connected";
  connectBtn.classList.remove("primary");
  connectBtn.classList.add("connected");
}

// --------- Init UI & TV -----------
function initUI() {
  setupTokenSelectors();
  initTVForPair(pairToken.value);
  updateMarketHeader("ETH");
  pairToken.addEventListener("change", () => {
    const t = pairToken.value;
    initTVForPair(t);
    updateMarketHeader(t);
  });
  fromAmount.addEventListener("input", updateAutoCalc);
  toAmount.addEventListener("input", () => {});
}

async function initTVForPair(t) {
  const tv = tvForToken(t);
  initTV(tv);
}

window.addEventListener("load", () => {
  initUI();
  walletModal.classList.add("hidden");
});
