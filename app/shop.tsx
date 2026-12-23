import { useEffect, useRef, useState } from "react";
import { Linking, ScrollView, View } from "react-native";
import { useAuth } from "../src/context/AuthContext";
import { Page, Segmented, SelectField } from "../src/components/kit";
import { Button, Card, Field, Input, Money, T, toast } from "../src/components/ui";
import { api } from "../src/lib/api";
import { apiErrorMessage, rawNum, titleCase } from "../src/lib/format";
import { C } from "../src/theme";

type Line = { productId: string; variantId?: string; name: string; price: number; original: number; quantity: number };
type Delivery = { id: string; name: string; kind: string; provider?: string; baseFee?: string; pickupAddress?: string; pickupInstructions?: string; pickupHours?: string };

function attemptId() {
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, c => {
    const n = Math.floor(Math.random() * 16);
    return (c === "x" ? n : (n & 3) | 8).toString(16);
  });
}

function quoteExpired(quote: any) {
  return !!quote?.expiresAt && Date.parse(quote.expiresAt) <= Date.now();
}

export default function Shop() {
  const { me } = useAuth();
  const subdomain = String(me.store?.subdomain || "");
  const currency = String(me.store?.currency || "NGN");
  const root = `/api/public/storefront/${encodeURIComponent(subdomain)}`;
  const checkout = `/api/public/checkout/${encodeURIComponent(subdomain)}`;
  const [store, setStore] = useState<any>(null);
  const [products, setProducts] = useState<any[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [cart, setCart] = useState<Line[]>([]);
  const [customer, setCustomer] = useState({ name: "", email: "" });
  const [address, setAddress] = useState({ street: "", city: "", state: "", phone: "", instructions: "" });
  const [deliveryId, setDeliveryId] = useState("");
  const [method, setMethod] = useState("flutterwave");
  const [quote, setQuote] = useState<any>(null);
  const [choice, setChoice] = useState("");
  const [busy, setBusy] = useState("load");
  const [error, setError] = useState("");
  const [order, setOrder] = useState<any>(null);
  const [status, setStatus] = useState<any>(null);
  const [variants, setVariants] = useState<Record<string, string>>({});
  const requestVersion = useRef(0);
  const attempt = useRef<{ body: string; key: string } | null>(null);
  const loadMore = async (next: string) => {
    setBusy("load");
    try {
      const page = await api.publicGet(`${root}/products?cursor=${encodeURIComponent(next)}`);
      setError("");
      setProducts(old => [...old, ...(page.items || [])]);
      setCursor(page.nextCursor || null);
    } catch (e: any) { setError(apiErrorMessage(e, "Couldn't load the storefront.")); }
    finally { setBusy(""); }
  };
  useEffect(() => {
    if (!subdomain) return;
    let active = true;
    void Promise.all([api.publicGet(root), api.publicGet(`${root}/products`)]).then(([info, page]) => {
      if (!active) return;
      setStore(info); setProducts(page.items || []); setCursor(page.nextCursor || null);
      setMethod(info.availablePaymentMethods?.[0] || "");
    }).catch(e => { if (active) setError(apiErrorMessage(e, "Couldn't load the storefront.")); })
      .finally(() => { if (active) setBusy(""); });
    return () => { active = false; };
  }, [root, subdomain]);
  const invalidateQuote = () => {
    requestVersion.current++;
    setQuote(null); setChoice("");
  };
  useEffect(() => {
    if (!quote?.expiresAt) return;
    const delay = Date.parse(quote.expiresAt) - Date.now();
    if (!Number.isFinite(delay)) return;
    const timer = setTimeout(() => { setQuote(null); setChoice(""); }, Math.max(0, delay));
    return () => clearTimeout(timer);
  }, [quote]);
  const options: Delivery[] = store?.deliveryOptions || [];
  const delivery = options.find(x => x.id === deliveryId);
  const selected = quote?.options?.find((x: any) => `${x.courierId}:${x.serviceCode}` === choice);
  const add = (p: any) => {
    const variant = (p.variants || []).find((v: any) => v.id === variants[p.id]);
    if (p.variants?.length && !variant) return toast.error("Choose a product variant first.");
    if ((variant?.stockStatus || p.stockStatus) === "OUT_OF_STOCK") return toast.error("This item is out of stock.");
    const id = variant?.id;
    const price = rawNum(variant?.sellingPrice ?? p.discountPrice ?? p.price);
    const original = variant?.sellingPrice != null ? price : rawNum(p.price);
    invalidateQuote();
    setCart(old => {
      const match = old.find(x => x.productId === p.id && x.variantId === id);
      return match ? old.map(x => x === match ? { ...x, quantity: Math.min(9999, x.quantity + 1) } : x)
        : [...old, { productId: p.id, ...(id ? { variantId: id } : {}), name: `${p.name}${variant ? ` · ${variant.name}` : ""}`, price, original, quantity: 1 }];
    });
  };
  const changeQty = (index: number, delta: number) => {
    invalidateQuote();
    setCart(old => old.map((x, i) => i === index ? { ...x, quantity: Math.min(9999, x.quantity + delta) } : x).filter(x => x.quantity > 0));
  };
  const items = () => cart.map(({ productId, variantId, quantity }) => ({ productId, ...(variantId ? { variantId } : {}), quantity }));
  const details = () => ({ customer: { name: customer.name.trim(), email: customer.email.trim() }, items: items(), deliveryOptionId: deliveryId,
    ...(delivery?.kind === "DELIVERY" ? { deliveryAddress: address.street.trim(), deliveryCity: address.city.trim(), deliveryState: address.state.trim(), deliveryPhone: address.phone.trim(), ...(address.instructions.trim() ? { deliveryInstructions: address.instructions.trim() } : {}) } : {}) });
  const validate = () => {
    if (!cart.length || !customer.name.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customer.email.trim())) return "Add items, your name and a valid email.";
    if (!delivery) return "Choose delivery or pickup.";
    if (delivery.kind === "DELIVERY" && ![address.street, address.city, address.state, address.phone].every(x => x.trim())) return "Enter the delivery street, city, state and phone.";
    return "";
  };
  const message = (e: any) => {
    const map: Record<string, string> = {
      SHIPBUBBLE_PICKUP_ADDRESS_INVALID: "The seller needs to correct the Main Branch address. Choose manual delivery or pickup.",
      SHIPBUBBLE_CUSTOMER_ADDRESS_INVALID: "Review your street, city, state and phone.",
      SHIPBUBBLE_NO_RATES: "No couriers serve this route. Choose another delivery option.",
      SHIPPING_WEIGHT_REQUIRED: "A product lacks shipping details. Choose manual delivery or pickup.",
      SHIPBUBBLE_PRODUCT_DETAILS_REQUIRED: "A product lacks shipping details. Choose manual delivery or pickup.",
      SHIPBUBBLE_MIXED_CATEGORIES: "This cart cannot be quoted as one parcel. Choose manual delivery or pickup.",
      SHIPBUBBLE_ADDRESS_VALIDATION_UNAVAILABLE: "Address validation is temporarily unavailable.",
      SHIPBUBBLE_UNAVAILABLE: "Delivery pricing is temporarily unavailable.", SHIPBUBBLE_RATES_FAILED: "Delivery pricing is temporarily unavailable.",
      SHIPBUBBLE_QUOTE_EXPIRED: "Request fresh courier prices.", SHIPBUBBLE_QUOTE_MISMATCH: "Request fresh courier prices.", SHIPBUBBLE_RATE_NOT_FOUND: "Request fresh courier prices.",
      MERCHANT_PAYMENT_ACCOUNT_REQUIRED: "The seller needs to complete bank setup.", MARKETPLACE_PAYMENTS_DISABLED: "Online payments are temporarily unavailable.", IDEMPOTENCY_KEY_REQUIRED: "Please retry the payment attempt.",
    };
    return `${e?.code ? `${e.code}: ` : ""}${map[e?.code] || apiErrorMessage(e, "Checkout failed.")}`;
  };
  const rates = async () => {
    const invalid = validate(); if (invalid) return setError(invalid);
    const version = ++requestVersion.current;
    setBusy("rates"); setError(""); setQuote(null); setChoice("");
    try { const q = await api.publicPost(`${checkout}/shipping-rates`, details()); if (version === requestVersion.current) setQuote(q); }
    catch (e: any) { if (version === requestVersion.current) setError(message(e)); }
    finally { setBusy(""); }
  };
  const pay = async () => {
    const invalid = validate(); if (invalid) return setError(invalid);
    if (!method || !store?.availablePaymentMethods?.includes(method)) return setError("No payment method is available.");
    if (delivery?.provider === "SHIPBUBBLE" && (!selected || !quote?.quoteId || quoteExpired(quote))) return setError("Request and select a current courier price.");
    const body = { ...details(), paymentMethod: method, ...(delivery?.provider === "SHIPBUBBLE" ? { shipbubbleQuoteId: quote.quoteId, shipbubbleCourierId: selected.courierId, shipbubbleServiceCode: selected.serviceCode } : {}) };
    const serialized = JSON.stringify(body);
    if (method === "flutterwave" && attempt.current?.body !== serialized) attempt.current = { body: serialized, key: attemptId() };
    setBusy("pay"); setError("");
    try {
      const res = await api.publicPost(checkout, body, method === "flutterwave" && attempt.current ? { "Idempotency-Key": attempt.current.key } : undefined);
      setOrder(res); setStatus(null); setCart([]); attempt.current = null;
      if (method === "flutterwave") {
        if (!res.payment?.redirectUrl) {
          setError("The order was created, but Flutterwave did not return a payment link. Refresh the order status or contact the seller.");
        } else {
          try { await Linking.openURL(res.payment.redirectUrl); }
          catch { setError("The order was created. Tap Open payment page to continue to Flutterwave."); }
        }
      }
    } catch (e: any) {
      if (["SHIPBUBBLE_QUOTE_EXPIRED", "SHIPBUBBLE_QUOTE_MISMATCH", "SHIPBUBBLE_RATE_NOT_FOUND"].includes(e?.code)) { setQuote(null); setChoice(""); }
      setError(message(e));
    } finally { setBusy(""); }
  };
  const refreshOrder = async (mark = false) => {
    if (!order?.order?.id) return;
    setBusy("status"); setError("");
    try { setStatus(mark ? await api.publicPost(`/api/public/orders/${order.order.id}/mark-paid`) : await api.publicGet(`/api/public/orders/${order.order.id}`)); }
    catch (e: any) { setError(message(e)); }
    finally { setBusy(""); }
  };
  const subtotal = cart.reduce((n, x) => n + x.price * x.quantity, 0);
  const discount = cart.reduce((n, x) => n + Math.max(0, x.original - x.price) * x.quantity, 0);
  const fee = delivery?.provider === "SHIPBUBBLE" ? rawNum(selected?.fee) : rawNum(delivery?.baseFee);
  const commission = method === "flutterwave" && store?.marketplaceCommission?.feePayer === "CUSTOMER" ? Math.round(subtotal * store.marketplaceCommission.rateBasisPoints / 10000 * 100) / 100 : 0;
  return <Page title="Storefront checkout"><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 12 }}>
    {error ? <T color={C.danger500}>{error}</T> : null}
    {!subdomain ? <T>Set up a store subdomain first.</T> : null}
    {busy === "load" ? <T>Loading storefront…</T> : null}
    {order ? <Card style={{ padding: 16, gap: 10 }}>
      <T w="display" size={17}>Order {order.order?.orderNumber}</T>
      <Money v={order.order?.total} currency={currency} />
      <T>Payment status: {titleCase(status?.status || order.order?.status || "PENDING")}</T>
      {order.payment?.bankDetails ? <T>{order.payment.bankDetails.bankName} · {order.payment.bankDetails.accountNumber} · {order.payment.reference}</T> : null}
      {order.payment?.redirectUrl ? <Button label="Open payment page" onPress={() => Linking.openURL(order.payment.redirectUrl)} /> : null}
      {order.payment?.provider === "bank_transfer" && !status ? <Button label="I have paid" onPress={() => refreshOrder(true)} /> : null}
      <Button label="Refresh payment status" busy={busy === "status"} onPress={() => refreshOrder()} />
      <Button label="Return to shop" variant="outline" onPress={() => { setOrder(null); setStatus(null); }} />
    </Card> : <>
      <T w="display" size={17}>Products</T>
      {products.map(p => <Card key={p.id} style={{ padding: 14, gap: 8 }}>
        <T w="bold">{p.name}</T><Money v={p.discountPrice ?? p.price} currency={currency} />
        {p.variants?.length ? <SelectField label="Variant" value={variants[p.id] || ""} options={p.variants.filter((v: any) => v.stockStatus !== "OUT_OF_STOCK").map((v: any) => ({ value: v.id, label: v.name }))} onChange={v => setVariants(old => ({ ...old, [p.id]: v }))} /> : null}
        <Button label="Add to cart" small onPress={() => add(p)} />
      </Card>)}
      {cursor ? <Button label="Load more products" onPress={() => loadMore(cursor)} /> : null}
      <T w="display" size={17}>Cart and checkout</T>
      {cart.map((x, i) => <Card key={`${x.productId}:${x.variantId}`} style={{ padding: 12, gap: 8 }}><T w="bold">{x.name}</T><Money v={x.price * x.quantity} currency={currency} /><View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}><Button label="−" small variant="outline" onPress={() => changeQty(i, -1)} /><T>{x.quantity}</T><Button label="+" small variant="outline" onPress={() => changeQty(i, 1)} /></View></Card>)}
      {cart.length ? <>
        <Field label="Name"><Input value={customer.name} onChangeText={name => { invalidateQuote(); setCustomer({ ...customer, name }); }} /></Field>
        <Field label="Email"><Input value={customer.email} onChangeText={email => { invalidateQuote(); setCustomer({ ...customer, email }); }} keyboardType="email-address" autoCapitalize="none" /></Field>
        <SelectField label="Delivery or pickup" value={deliveryId} options={options.map(x => ({ value: x.id, label: x.name }))} onChange={v => { invalidateQuote(); setDeliveryId(v); }} />
        {delivery?.kind === "PICKUP" ? <T size={12}>{[delivery.pickupAddress, delivery.pickupInstructions, delivery.pickupHours].filter(Boolean).join(" · ")}</T> : null}
        {delivery?.kind === "DELIVERY" ? <>
          {([['street', 'Street address'], ['city', 'City'], ['state', 'State'], ['phone', 'Delivery phone'], ['instructions', 'Instructions (optional)']] as const).map(([key, label]) => <Field key={key} label={label}><Input value={address[key]} onChangeText={v => { invalidateQuote(); setAddress(old => ({ ...old, [key]: v })); }} keyboardType={key === "phone" ? "phone-pad" : "default"} /></Field>)}
        </> : null}
        {delivery?.provider === "SHIPBUBBLE" ? <><Button label="Get courier prices" busy={busy === "rates"} onPress={rates} />
          {(quote?.options || []).map((x: any) => <Button key={`${x.courierId}:${x.serviceCode}`} label={`${x.name} · ${x.currency || currency} ${x.fee}${choice === `${x.courierId}:${x.serviceCode}` ? " ✓" : ""}`} variant="outline" onPress={() => setChoice(`${x.courierId}:${x.serviceCode}`)} />)}</> : null}
        <Segmented options={(store?.availablePaymentMethods || []).map((m: string) => ({ value: m, label: m === "flutterwave" ? "Flutterwave" : "Bank transfer" }))} value={method} onChange={setMethod} />
        <Card style={{ padding: 14, gap: 6 }}>
          <T>Product subtotal</T><Money v={subtotal + discount} currency={currency} />
          {discount > 0 ? <><T>Product discount</T><Money v={discount} currency={currency} /></> : null}
          <T>Delivery fee</T><Money v={fee} currency={currency} />
          {method === "flutterwave" && store?.marketplaceCommission?.feePayer === "CUSTOMER" ? <><T>Brikoh fee</T><Money v={commission} currency={currency} /></> : null}
          <T w="bold">Total</T><Money v={subtotal + fee + commission} currency={currency} />
        </Card>
        <Button label="Proceed to payment" busy={busy === "pay"} onPress={pay} />
      </> : null}
    </>}
  </ScrollView></Page>;
}
