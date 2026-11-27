// 手机端加密：只用电脑的公钥加密新日记，手机自己解不开。
// 和 src/diary_cli/phone.py 的 decrypt_item 对应：
//   临时 ECDH(P-256) → HKDF-SHA256(salt = 临时公钥 ‖ 电脑公钥, info = "diary-phone-v1") → AES-256-GCM(AAD = info)

const INFO = new TextEncoder().encode("diary-phone-v1");

export function b64(u8) {
  let s = "";
  // 分段展开：一次展开太多参数，Safari / V8 会栈溢出
  for (let i = 0; i < u8.length; i += 0x1000) s += String.fromCharCode(...u8.subarray(i, i + 0x1000));
  return btoa(s);
}
export const unb64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

const pad = (n) => String(n).padStart(2, "0");

// 和 Python 的 datetime.now().astimezone().isoformat(timespec="seconds") 同样格式
export function isoNow(d = new Date()) {
  const off = -d.getTimezoneOffset();
  const sign = off >= 0 ? "+" : "-";
  const a = Math.abs(off);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T` +
    `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}` +
    `${sign}${pad(Math.floor(a / 60))}:${pad(a % 60)}`;
}

export function randomHex(bytes = 16) {
  return Array.from(crypto.getRandomValues(new Uint8Array(bytes)),
    (b) => b.toString(16).padStart(2, "0")).join("");
}

export async function encryptEntry(text, pubB64, now = new Date()) {
  const subtle = crypto.subtle;
  const macRaw = unb64(pubB64);
  const macPub = await subtle.importKey("raw", macRaw, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const eph = await subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const ephRaw = new Uint8Array(await subtle.exportKey("raw", eph.publicKey));
  const shared = await subtle.deriveBits({ name: "ECDH", public: macPub }, eph.privateKey, 256);
  const hk = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const salt = new Uint8Array(ephRaw.length + macRaw.length);
  salt.set(ephRaw); salt.set(macRaw, ephRaw.length);
  const aes = await subtle.deriveKey({ name: "HKDF", hash: "SHA-256", salt, info: INFO },
    hk, { name: "AES-GCM", length: 256 }, false, ["encrypt"]);
  const nonce = crypto.getRandomValues(new Uint8Array(12));
  const plain = new TextEncoder().encode(JSON.stringify({ text, created: isoNow(now), id: randomHex() }));
  const ct = new Uint8Array(await subtle.encrypt({ name: "AES-GCM", iv: nonce, additionalData: INFO }, aes, plain));
  return { v: 1, eph_pub: b64(ephRaw), nonce: b64(nonce), ct: b64(ct) };
}
