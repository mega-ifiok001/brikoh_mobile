import { useCallback, useEffect, useState } from "react";
import { ScrollView, View } from "react-native";
import { Button, Card, Field, Input, Money, Pill, Skeleton, T, toast } from "../ui";
import { Segmented } from "../kit";
import { api } from "../../lib/api";
import { apiErrorMessage, fd, titleCase } from "../../lib/format";
import { C } from "../../theme";

const fetchSettings = () => Promise.allSettled([
  api.get("/api/dashboard/payments/merchant-account"),
  api.get("/api/dashboard/payments/commission-settings"),
  api.get("/api/dashboard/payments/settlements"),
]);

export default function MarketplacePayments() {
  const [account, setAccount] = useState<any>(null);
  const [commission, setCommission] = useState<any>(null);
  const [settlements, setSettlements] = useState<any[]>([]);
  const [bankCode, setBankCode] = useState("");
  const [number, setNumber] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [settlementError, setSettlementError] = useState("");
  const [busy, setBusy] = useState("");
  const applySettings = useCallback(([a, c, s]: Awaited<ReturnType<typeof fetchSettings>>) => {
    setError("");
    setSettlementError("");
    if (a.status === "fulfilled") setAccount(a.value);
    if (c.status === "fulfilled") setCommission(c.value);
    if (a.status === "rejected" || c.status === "rejected") {
      const failure = a.status === "rejected" ? a.reason : c.status === "rejected" ? c.reason : null;
      setError(apiErrorMessage(failure, "Couldn't load payment settings."));
    }
    if (s.status === "fulfilled") setSettlements(Array.isArray(s.value?.settlements) ? s.value.settlements : []);
    else setSettlementError(apiErrorMessage(s.reason, "Couldn't load settlements."));
    setLoading(false);
  }, []);
  const load = () => { void fetchSettings().then(applySettings); };
  useEffect(() => { void fetchSettings().then(applySettings); }, [applySettings]);
  const saveBank = async () => {
    if (bankCode.trim().length < 2 || !/^\d{10}$/.test(number)) return toast.error("Enter a bank code and a 10-digit account number.");
    setBusy("bank");
    try {
      const result = await api.put("/api/dashboard/payments/merchant-account", { bankCode: bankCode.trim(), accountNumber: number });
      setAccount({ ...result, configured: true });
      setNumber("");
      toast.success(result?.status === "ACTIVE" ? "Online payments are ready." : "Bank setup submitted.");
    } catch (e: any) { toast.error(apiErrorMessage(e, "Couldn't verify the bank account.")); }
    finally { setBusy(""); }
  };
  const savePayer = async (feePayer: string) => {
    setBusy("commission");
    try {
      setCommission(await api.put("/api/dashboard/payments/commission-settings", { feePayer }));
      toast.success("Commission setting saved.");
    } catch (e: any) { toast.error(apiErrorMessage(e, "Couldn't save commission settings.")); }
    finally { setBusy(""); }
  };
  if (loading) return <View style={{ padding: 16, gap: 12 }}><Skeleton h={70} /><Skeleton h={70} /></View>;
  const active = account?.status === "ACTIVE";
  const rate = typeof commission?.rateBasisPoints === "number" ? commission.rateBasisPoints / 100 : null;
  return <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, paddingBottom: 40, gap: 14 }}>
    <T w="display" size={17}>Flutterwave payments</T>
    {error ? <><T color={C.danger500}>{error}</T><Button label="Retry" onPress={load} /></> : <>
      <Card style={{ padding: 14, gap: 8 }}>
        <Pill tone={active ? "green" : "neutral"}>{active ? "Online payments ready" : "Online payments not ready"}</Pill>
        <T size={13}>{account?.status ? `Bank status: ${titleCase(account.status)}` : "No verified bank account"}</T>
        {account?.bankName ? <T size={12} color={C.ink400}>{account.bankName} · {account.accountName} · {account.accountNumberMasked}</T> : null}
      </Card>
      {active ? <T size={12} color={C.ink400}>Contact support to change an active settlement account.</T> : <>
        <Field label="Bank code" hint="Nigerian bank code, for example 058."><Input value={bankCode} onChangeText={setBankCode} autoCapitalize="none" placeholder="058" /></Field>
        <Field label="Account number"><Input value={number} onChangeText={v => setNumber(v.replace(/\D/g, "").slice(0, 10))} keyboardType="number-pad" maxLength={10} placeholder="10 digits" /></Field>
        <Button label="Verify bank account" busy={busy === "bank"} onPress={saveBank} />
      </>}
      <T w="display" size={17}>Brikoh commission</T>
      <T size={12} color={C.ink400}>{rate != null ? `${rate}% of the discounted product subtotal. ` : ""}Delivery is excluded. Bank transfers have no Brikoh commission.</T>
      <Segmented options={[{ value: "CUSTOMER", label: "Customer pays" }, { value: "MERCHANT", label: "Merchant pays" }]} value={commission?.feePayer || ""} onChange={v => { if (!busy && v !== commission?.feePayer) void savePayer(v); }} />
    </>}
    <T w="display" size={17}>Payments and settlements</T>
    {settlementError ? <><T color={C.danger500}>{settlementError}</T><Button label="Retry" onPress={load} /></> : settlements.length === 0 ? <T size={12} color={C.ink400}>No payments yet.</T> : settlements.map(s => <Card key={s.reference || s.orderId} style={{ padding: 14, gap: 5 }}>
      <Money v={s.total} currency={s.currency || "NGN"} />
      <T size={12}>{s.reference} · {titleCase(s.transactionStatus || "unknown")}</T>
      <T size={12} color={C.ink400}>{titleCase(s.settlement?.status || "unknown")} · {fd(s.settlement?.settledAt || s.paidAt)}</T>
      {s.settlement?.detail ? <T size={12} color={C.ink400}>{s.settlement.detail}</T> : null}
    </Card>)}
  </ScrollView>;
}
