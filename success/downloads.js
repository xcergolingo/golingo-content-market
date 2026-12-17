"use strict";

const sessionId = new URLSearchParams(location.search).get("session_id");
const receiptToken = new URLSearchParams(location.hash.slice(1)).get("receipt");
const byId = id => document.getElementById(id);
const receiptMessage = byId("receipt-message");
const checkButton = byId("check-payment");
const downloadMessage = byId("download-message");
let purchaseItems = [];
let checkingPayment = false;

async function purchaseRequest(action, details = {}) {
  return postMarket("stripe", {
    action,
    session_id: sessionId,
    receipt: receiptToken,
    ...details
  });
}

function clearPurchasedCourses(items) {
  try {
    const key = `golingo_cart_handled:${sessionId}`;
    if (sessionStorage.getItem(key)) return;
    const purchasedKeys = new Set(items.flatMap(item =>
      [item.course_id, courseKey(item.course_id, item.course_name)]));
    const cart = JSON.parse(localStorage.getItem(CART_STORAGE_KEY) || "[]");
    if (Array.isArray(cart)) {
      localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart.filter(id => !purchasedKeys.has(id))));
    }
    sessionStorage.setItem(key, "1");
  } catch {}
}

async function downloadCourse(index) {
  const result = await purchaseRequest("download", { item_index: index });
  if (typeof result?.filename !== "string" || !result.content) throw new Error("file_unavailable");
  const file = new Blob([JSON.stringify(result.content, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(file);
  const link = document.createElement("a");
  link.href = url;
  link.download = result.filename;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2500);
}

async function startDownloads(indexes, button) {
  button.disabled = true;
  downloadMessage.textContent = "Preparing your download…";
  try {
    for (const index of indexes) await downloadCourse(index);
    downloadMessage.textContent = indexes.length === 1 ? "Download started." : "Downloads started.";
  } catch {
    downloadMessage.textContent = "A course couldn’t be downloaded. Try again or contact support with your Stripe receipt.";
  } finally {
    button.disabled = false;
  }
}

function renderCourses(items) {
  const list = byId("download-items");
  list.replaceChildren();
  items.forEach((course, index) => {
    const item = document.createElement("li");
    item.className = "download-item";
    const name = document.createElement("span");
    name.className = "download-item-name";
    name.textContent = course.course_name;
    const download = document.createElement("button");
    download.type = "button";
    download.className = "button button-secondary";
    download.textContent = "Download";
    download.setAttribute("aria-label", `Download ${name.textContent}`);
    download.addEventListener("click", () => startDownloads([index], download));
    item.append(name, download);
    list.append(item);
  });
  byId("download-all").hidden = items.length < 2;
  byId("receipt-downloads").hidden = false;
  clearPurchasedCourses(items);
}

async function checkPayment() {
  if (checkingPayment) return;
  if (!sessionId || !receiptToken) {
    receiptMessage.textContent = "Open the download link from Stripe. If you paid and need help with your order, contact support with your Stripe receipt.";
    return;
  }

  checkingPayment = true;
  checkButton.disabled = true;
  receiptMessage.textContent = "Checking your payment with Stripe…";
  try {
    const order = await purchaseRequest("order");
    if (!Array.isArray(order?.items) || !order.items.length) throw new Error("order_unavailable");
    purchaseItems = order.items;
    checkButton.hidden = true;
    byId("receipt-title").textContent = "Your courses are ready";
    receiptMessage.textContent = "Download your files and open them in GoLingo. Importing requires a paid GoLingo app subscription.";
    renderCourses(purchaseItems);
  } catch (error) {
    checkButton.hidden = false;
    if (error.message === "payment_pending") {
      receiptMessage.textContent = "Stripe hasn’t confirmed your payment yet. Check again once the payment finishes.";
    } else if (error.message === "order_expired") {
      receiptMessage.textContent = "This checkout expired. Open your cart to try again.";
      checkButton.hidden = true;
    } else if (error.message === "order_unavailable") {
      receiptMessage.textContent = "This download link is unavailable. If you paid, contact support with your Stripe receipt.";
      checkButton.hidden = true;
    } else {
      receiptMessage.textContent = "We couldn’t reach Stripe to confirm your payment. Please check again.";
    }
  } finally {
    checkingPayment = false;
    checkButton.disabled = false;
  }
}

checkButton.addEventListener("click", checkPayment);
byId("download-all").addEventListener("click", event =>
  startDownloads(purchaseItems.map((item, index) => index), event.currentTarget));
if (sessionId) {
  byId("receipt-reference").hidden = false;
  byId("receipt-session").textContent = sessionId;
}
checkPayment();
