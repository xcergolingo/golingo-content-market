"use strict";

const money = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" });
const languageNames = new Intl.DisplayNames("en", { type: "language", fallback: "none" });
const coverArt = {
  English: "./assets/course-english.webp",
  French: "./assets/course-french.webp",
  Japanese: "./assets/course-japanese.webp",
  Spanish: "./assets/course-spanish.webp"
};

const byId = id => document.getElementById(id);
const grid = byId("course-grid");
const search = byId("course-search");
const filters = byId("language-filters");
const pairSelect = byId("pair-filter");
const sortSelect = byId("course-sort");
const cartDialog = byId("cart-dialog");
const previewDialog = byId("preview-dialog");
const checkoutButton = byId("checkout-btn");
const checkoutLabel = checkoutButton.querySelector("span");

let courses = new Map();
let cartIds = readCartIds([]);
let catalogState = "idle";
let selectedTarget = "";
let activePreview = null;
let checkingOut = false;
let toastTimer;
const courseMedia = new Map();
const coversInView = new IntersectionObserver(entries => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    const image = entry.target;
    coversInView.unobserve(image);
    const course = courses.get(image.dataset.courseId);
    if (!course) continue;
    loadCourseMedia(course).then(({ imageUrl }) => applyMerchantCover(image, course, imageUrl));
  }
}, { rootMargin: "160px" });

function textValue(value) {
  return typeof value === "string" ? value.trim() : "";
}

function formatPrice(cents) {
  return money.format(cents / 100);
}

function formatLanguage(value) {
  if (/^[a-z]{2,3}(?:-[a-z]{4})?(?:-[a-z]{2})?$/i.test(value)) {
    const name = languageNames.of(value);
    if (name) return name;
  }
  return value.charAt(0).toLocaleUpperCase() + value.slice(1);
}

function parsePair(value) {
  const parts = textValue(value).split(/\s*(?:->|→|➜)\s*/u);
  if (parts.length !== 2 || !parts.every(Boolean)) return null;
  const [source, target] = parts.map(formatLanguage);
  return { source, target, label: `${source} → ${target}` };
}

function webUrl(value) {
  try {
    const url = new URL(textValue(value));
    return ["https:", "http:"].includes(url.protocol) ? url.href : "";
  } catch {
    return "";
  }
}

function searchKey(value) {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase()
    .replace(/->|[→➜]/gu, " ").replace(/\s+/g, " ").trim();
}

function toCourse(item) {
  const courseId = item?.course_id;
  const courseName = item?.course_name;
  const priceCents = item?.price_cents;
  if (!textValue(courseId) || !textValue(courseName) || !Number.isSafeInteger(priceCents) || priceCents <= 0) {
    return null;
  }
  const titlePair = parsePair(courseName);
  const pair = parsePair(item.language_pair) ?? titlePair;
  const target = pair?.target ?? "";
  const title = titlePair ? `${target} practice` : courseName.trim();
  const sampleText = textValue(item.preview_text);
  const translation = textValue(item.preview_translation);
  const summary = sampleText || translation;
  const lessonCount = Number.isSafeInteger(item.lesson_count) ? Math.max(0, item.lesson_count) : 0;
  const searchable = searchKey([title, courseName, pair?.label, target, summary, translation].filter(Boolean).join(" "));

  return {
    id: courseKey(courseId, courseName), courseId, courseName, title, pair, target, summary, searchable,
    priceCents, sampleText, translation, lessonCount,
    image: Object.hasOwn(coverArt, target) ? coverArt[target] : "./assets/marketplace-hero.webp"
  };
}

function loadCourseMedia(course) {
  const cached = courseMedia.get(course.id);
  if (cached && cached.expires > Date.now()) return cached.promise;

  const promise = postMarket("content-market-show-meta-url", { course_id: course.courseId })
    .then(data => ({ imageUrl: webUrl(data?.image_url) }))
    .catch(() => {
      courseMedia.delete(course.id);
      return {};
    });
  courseMedia.set(course.id, { promise, expires: Date.now() + 5 * 60_000 });
  return promise;
}

function setFallbackCover(image, course) {
  image.dataset.courseId = course.id;
  image.removeAttribute("data-portrait");
  image.src = course.image;
}

async function applyMerchantCover(image, course, url, allowPortrait = false) {
  if (!url || !image.isConnected) return;
  const cover = new Image();
  cover.src = url;
  try { await cover.decode(); } catch { return; }
  const portrait = cover.naturalWidth / cover.naturalHeight < 1.3;
  if ((portrait && !allowPortrait) || !image.isConnected || image.dataset.courseId !== course.id) return;
  image.toggleAttribute("data-portrait", portrait);
  image.src = url;
}

function lessonCountText(count) {
  return `${count} ${count === 1 ? "lesson" : "lessons"}`;
}

function compareLessons(left, right) {
  return right.lessonCount - left.lessonCount;
}

function featureCourses(list) {
  const ranked = list.toSorted((left, right) =>
    compareLessons(left, right)
    || Number(right.title === right.courseName) - Number(left.title === left.courseName)
    || right.title.length - left.title.length
  );
  const firstByLanguage = new Map();
  for (const course of ranked) {
    if (course.target && !firstByLanguage.has(course.target)) firstByLanguage.set(course.target, course);
  }
  return [
    ...firstByLanguage.values(),
    ...ranked.filter(course => firstByLanguage.get(course.target) !== course)
  ];
}

function visibleCourses() {
  const query = searchKey(search.value);
  const words = query ? query.split(" ") : [];
  const list = [...courses.values()].filter(course =>
    (!selectedTarget || course.target === selectedTarget)
    && (!pairSelect.value || course.pair?.label === pairSelect.value)
    && words.every(word => course.searchable.includes(word))
  );

  switch (sortSelect.value) {
    case "lessons": return list.sort(compareLessons);
    case "price-low": return list.sort((a, b) => a.priceCents - b.priceCents);
    case "price-high": return list.sort((a, b) => b.priceCents - a.priceCents);
    case "title": return list.sort((a, b) => a.title.localeCompare(b.title));
    default: return featureCourses(list);
  }
}

function setTarget(target) {
  selectedTarget = target;
  for (const chip of filters.querySelectorAll("button")) {
    chip.setAttribute("aria-pressed", String(chip.dataset.language === target));
  }
}

function populateFilters() {
  const targets = [...new Set([...courses.values()].map(course => course.target).filter(Boolean))].sort();
  filters.replaceChildren();
  for (const target of ["", ...targets]) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "filter-chip";
    button.dataset.language = target;
    button.textContent = target || "All languages";
    filters.append(button);
  }
  setTarget(targets.includes(selectedTarget) ? selectedTarget : "");

  const previousPair = pairSelect.value;
  const pairs = [...new Set([...courses.values()].map(course => course.pair?.label).filter(Boolean))].sort();
  pairSelect.replaceChildren(new Option("All language pairs", ""));
  for (const label of pairs) pairSelect.add(new Option(label, label));
  if (pairs.includes(previousPair)) pairSelect.value = previousPair;
}

function setCatalogMessage(title, description, action = "", text = "") {
  byId("catalog-message").hidden = !title;
  byId("catalog-message-title").textContent = title;
  byId("catalog-message-body").textContent = description;
  const button = byId("catalog-action");
  button.hidden = !action;
  button.dataset.action = action;
  button.textContent = text;
}

function renderCatalog() {
  coversInView.disconnect();
  grid.replaceChildren();
  grid.setAttribute("aria-busy", String(catalogState === "loading"));
  const status = byId("catalog-status");
  setCatalogMessage("", "");

  if (catalogState === "loading") {
    status.textContent = "Loading courses…";
    return;
  }
  if (catalogState === "error") {
    status.textContent = "";
    setCatalogMessage("The catalog couldn’t load", "Try again to get the latest courses and prices.", "retry", "Try again");
    return;
  }

  const list = visibleCourses();
  status.textContent = `${list.length} ${list.length === 1 ? "course" : "courses"}`;
  if (!courses.size) {
    setCatalogMessage("No courses available", "Check back for new courses.");
  } else if (!list.length) {
    setCatalogMessage("No courses match", "Try another search or clear the language filters.", "clear", "Clear filters");
  }

  for (const course of list) {
    const card = byId("course-card").content.firstElementChild.cloneNode(true);
    card.dataset.language = course.target;
    const image = card.querySelector("img");
    setFallbackCover(image, course);
    card.querySelector(".course-cover").setAttribute("aria-label", `Preview ${course.title}`);
    for (const button of card.querySelectorAll("[data-preview]")) button.dataset.preview = course.id;

    const pairLabel = card.querySelector(".pair-label");
    pairLabel.textContent = course.pair?.label || course.target;
    pairLabel.hidden = !pairLabel.textContent;
    const lessonCount = card.querySelector(".lesson-count");
    lessonCount.hidden = !course.lessonCount;
    lessonCount.querySelector("span").textContent = lessonCountText(course.lessonCount);
    card.querySelector(".course-title").textContent = course.title;
    card.querySelector(".course-summary").textContent = course.summary || "Downloadable course for the GoLingo app.";
    card.querySelector(".course-price").textContent = formatPrice(course.priceCents);

    const add = card.querySelector("[data-add]");
    add.dataset.add = course.id;
    renderAddButton(add, course);
    grid.append(card);
    coversInView.observe(image);
  }
}

function renderAddButton(button, course) {
  const inCart = cartIds.includes(course.id);
  const label = inCart ? "In cart" : "Add to cart";
  button.querySelector("span").textContent = label;
  button.querySelector("use").setAttribute("href", inCart ? "./assets/icons.svg#check" : "./assets/icons.svg#plus");
  button.setAttribute("aria-label", inCart ? `View cart for ${course.title}` : `Add ${course.title} to cart`);
  button.toggleAttribute("data-in-cart", inCart);
}

async function loadCatalog() {
  if (catalogState === "loading") return;
  catalogState = "loading";
  renderCatalog();
  renderCart();
  try {
    const list = await postMarket("content-market-list-data", {});
    if (!Array.isArray(list)) throw new Error("Expected a course list");
    courses = new Map(list.map(toCourse).filter(Boolean).map(course => [course.id, course]));
    const priorIds = new Map([...courses.values()].map(course => [course.courseId, course.id]));
    const upgradedCart = [...new Set(cartIds.map(id => priorIds.get(id) ?? id))];
    if (JSON.stringify(upgradedCart) !== JSON.stringify(cartIds)) storeCart(upgradedCart);
    populateFilters();
    catalogState = "ready";
  } catch (error) {
    console.warn("Could not read the course catalog", error);
    catalogState = "error";
  }
  search.disabled = pairSelect.disabled = sortSelect.disabled = catalogState !== "ready" || !courses.size;
  for (const button of filters.querySelectorAll("button")) button.disabled = search.disabled;
  renderCatalog();
  syncCartUI();
}

function clearFilters() {
  search.value = "";
  pairSelect.value = "";
  setTarget("");
  renderCatalog();
  search.focus();
}

function renderPreviewButton() {
  if (activePreview) {
    byId("preview-add").textContent = cartIds.includes(activePreview.id) ? "View cart" : "Add to cart";
  }
}

function openPreview(course) {
  activePreview = course;
  byId("preview-title").textContent = course.title;
  const facts = [course.pair?.label || course.target, course.lessonCount ? lessonCountText(course.lessonCount) : ""];
  byId("preview-meta").textContent = facts.filter(Boolean).join(" · ");
  byId("preview-price").textContent = formatPrice(course.priceCents);

  const original = byId("preview-sample");
  original.textContent = course.sampleText;
  original.hidden = !course.sampleText;
  const translation = byId("preview-translation");
  translation.textContent = course.translation;
  translation.hidden = !course.translation || course.sampleText === course.translation;
  byId("preview-no-sample").hidden = Boolean(course.sampleText || course.translation);
  setFallbackCover(byId("preview-cover"), course);
  renderPreviewButton();
  previewDialog.showModal();

  loadCourseMedia(course).then(({ imageUrl }) => {
    if (!previewDialog.open || activePreview !== course) return;
    applyMerchantCover(byId("preview-cover"), course, imageUrl, true);
  });
}

function readCartIds(fallback) {
  try {
    const value = localStorage.getItem(CART_STORAGE_KEY);
    if (value === null) return [];
    const ids = JSON.parse(value);
    return Array.isArray(ids) ? [...new Set(ids.filter(id => typeof id === "string"))] : fallback;
  } catch {
    return fallback;
  }
}

function storeCart(nextIds) {
  cartIds = nextIds;
  try { localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cartIds)); } catch {}
  syncCartUI();
}

function getCart() {
  return cartIds.map(id => courses.get(id)).filter(Boolean);
}

function announceCart(message) {
  const feedback = byId("cart-feedback");
  feedback.textContent = message;
  feedback.classList.add("is-visible");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => feedback.classList.remove("is-visible"), 3000);
}

function addToCart(course) {
  if (!cartIds.includes(course.id)) {
    storeCart([...cartIds, course.id]);
    if (!previewDialog.open) announceCart(`${course.title} added to your cart.`);
  }
}

function makeCartItem(course) {
  const item = document.createElement("li");
  item.className = "cart-item";

  const image = document.createElement("img");
  image.src = course.image;
  image.alt = "";
  const heading = document.createElement("div");
  const name = document.createElement("p");
  name.className = "cart-item-name";
  name.textContent = course.title;
  const pair = document.createElement("p");
  pair.className = "cart-item-pair";
  pair.textContent = course.pair?.label || course.target;
  heading.append(name, pair);

  const details = document.createElement("div");
  details.className = "cart-item-detail";
  const price = document.createElement("span");
  price.className = "cart-item-price";
  price.textContent = formatPrice(course.priceCents);
  const remove = document.createElement("button");
  remove.className = "cart-remove";
  remove.type = "button";
  remove.textContent = "Remove";
  remove.setAttribute("aria-label", `Remove ${course.title} from cart`);
  remove.disabled = checkingOut;
  remove.addEventListener("click", () => {
    if (checkingOut) return;
    byId("checkout-error").hidden = true;
    storeCart(cartIds.filter(id => id !== course.id));
    (byId("cart-items").querySelector("button") ?? byId("continue-shopping")).focus();
  });
  details.append(price, remove);
  item.append(image, heading, details);
  return item;
}

function renderCart() {
  const items = getCart();
  const count = catalogState === "ready" ? items.length : cartIds.length;
  byId("cart-count").textContent = count;
  byId("open-cart").setAttribute("aria-label", `Cart, ${count} ${count === 1 ? "course" : "courses"}`);
  const message = byId("cart-message");
  const waitingForCatalog = cartIds.length > 0 && catalogState !== "ready";
  message.textContent = catalogState === "error" ? "Reload the catalog to see the courses in your cart." : "Loading your cart…";
  message.hidden = !waitingForCatalog;
  byId("cart-retry").hidden = !waitingForCatalog || catalogState !== "error";
  byId("cart-empty").hidden = waitingForCatalog || items.length > 0;
  byId("cart-items").replaceChildren(...items.map(makeCartItem));
  byId("cart-footer").hidden = !items.length;
  byId("cart-total").textContent = formatPrice(items.reduce((sum, item) => sum + item.priceCents, 0));
  checkoutButton.disabled = !items.length || checkingOut || catalogState !== "ready";
}

function syncCartUI() {
  renderCart();
  for (const button of grid.querySelectorAll("[data-add]")) {
    renderAddButton(button, courses.get(button.dataset.add));
  }
  renderPreviewButton();
}

function openCart() {
  if (previewDialog.open) previewDialog.close();
  renderCart();
  if (!cartDialog.open) cartDialog.showModal();
}

async function startCheckout() {
  const cart = getCart();
  if (!cart.length || checkingOut || catalogState !== "ready") return;

  checkingOut = true;
  byId("checkout-error").hidden = true;
  checkoutLabel.textContent = "Opening Stripe…";
  renderCart();

  let navigating = false;
  try {
    const payload = await postMarket("stripe", {
      action: "checkout",
      items: cart.map(course => ({ id: course.courseId, title: course.courseName }))
    });
    const checkoutUrl = webUrl(payload?.url);
    if (!checkoutUrl || new URL(checkoutUrl).origin !== "https://checkout.stripe.com") {
      throw new Error("Stripe did not return a checkout URL");
    }
    window.location.assign(checkoutUrl);
    navigating = true;
  } catch (error) {
    console.warn("Could not open Stripe checkout", error);
    const messages = {
      course_unavailable: "A course in your cart is no longer available. Review your cart and try again.",
      invalid_cart: "Choose up to 40 courses per checkout."
    };
    byId("checkout-error").textContent = messages[error.message]
      || "Stripe checkout couldn’t open. Your courses are still in your cart. Please try again.";
    byId("checkout-error").hidden = false;
  } finally {
    if (!navigating) {
      checkingOut = false;
      checkoutLabel.textContent = "Continue to Stripe";
      renderCart();
    }
  }
}

filters.addEventListener("click", event => {
  const button = event.target.closest("[data-language]");
  if (!button) return;
  const target = button.dataset.language;
  const matchingPair = [...courses.values()].some(course => course.target === target && course.pair?.label === pairSelect.value);
  if (!matchingPair) pairSelect.value = "";
  setTarget(target);
  renderCatalog();
});

pairSelect.addEventListener("change", () => {
  if (pairSelect.value) {
    const course = [...courses.values()].find(course => course.pair?.label === pairSelect.value);
    if (course) setTarget(course.target);
  }
  renderCatalog();
});
search.addEventListener("input", renderCatalog);
sortSelect.addEventListener("change", renderCatalog);
byId("catalog-action").addEventListener("click", event => {
  if (event.currentTarget.dataset.action === "retry") loadCatalog();
  else clearFilters();
});

grid.addEventListener("click", event => {
  const add = event.target.closest("[data-add]");
  const preview = event.target.closest("[data-preview]");
  if (add) {
    const course = courses.get(add.dataset.add);
    if (cartIds.includes(course.id)) openCart();
    else addToCart(course);
  } else if (preview) {
    openPreview(courses.get(preview.dataset.preview));
  }
});

for (const dialog of [cartDialog, previewDialog]) {
  dialog.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  dialog.addEventListener("click", event => {
    if (event.target === dialog) dialog.close();
  });
}

byId("open-cart").addEventListener("click", openCart);
byId("continue-shopping").addEventListener("click", () => {
  cartDialog.close();
  byId("catalog-title").scrollIntoView({ block: "start" });
  search.focus({ preventScroll: true });
});
byId("cart-retry").addEventListener("click", loadCatalog);
checkoutButton.addEventListener("click", startCheckout);

byId("preview-add").addEventListener("click", () => {
  if (!activePreview) return;
  if (cartIds.includes(activePreview.id)) openCart();
  else addToCart(activePreview);
});
previewDialog.addEventListener("close", () => {
  if (previewDialog.open) return;
  activePreview = null;
});

window.addEventListener("storage", event => {
  if (event.key === CART_STORAGE_KEY || event.key === null) {
    cartIds = readCartIds([]);
    syncCartUI();
  }
});
window.addEventListener("pageshow", event => {
  if (!event.persisted) return;
  checkingOut = false;
  cartIds = readCartIds(cartIds);
  checkoutLabel.textContent = "Continue to Stripe";
  syncCartUI();
});

loadCatalog();
if (new URLSearchParams(window.location.search).get("cart") === "open") openCart();
