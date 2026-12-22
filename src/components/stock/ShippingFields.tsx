import { useEffect, useState } from "react";
import { View } from "react-native";
import { SelectField } from "../kit";
import { Button, T } from "../ui";
import { api } from "../../lib/api";
import { apiErrorMessage } from "../../lib/format";
import { C } from "../../theme";

export default function ShippingFields({ category, box, onChange }: {
  category: string; box: string; onChange: (values: { shipbubbleCategoryId: string; shipbubbleBoxSizeId: string }) => void;
}) {
  const [categories, setCategories] = useState<{ value: string; label: string }[]>([]);
  const [boxes, setBoxes] = useState<{ value: string; label: string }[]>([]);
  const [error, setError] = useState("");
  const applyOptions = (res: any) => {
      setError("");
      setCategories((res?.categories || []).map((x: any) => ({ value: String(x.id), label: x.name })));
      setBoxes((res?.packageSizes || []).map((x: any) => ({ value: String(x.id), label: `${x.name} · ${x.lengthCm} × ${x.widthCm} × ${x.heightCm} cm` })));
  };
  const load = () => { void api.get("/api/dashboard/products/shipping-options").then(applyOptions).catch(e => setError(apiErrorMessage(e, "Couldn't load shipping choices."))); };
  useEffect(() => {
    void api.get("/api/dashboard/products/shipping-options").then(res => {
      setCategories((res?.categories || []).map((x: any) => ({ value: String(x.id), label: x.name })));
      setBoxes((res?.packageSizes || []).map((x: any) => ({ value: String(x.id), label: `${x.name} · ${x.lengthCm} × ${x.widthCm} × ${x.heightCm} cm` })));
    }).catch(e => setError(apiErrorMessage(e, "Couldn't load shipping choices.")));
  }, []);
  return <View style={{ gap: 10 }}>
    {error ? <><T size={12} color={C.danger500}>{error}</T><Button label="Retry shipping choices" small onPress={load} /></> : <>
      <SelectField label="Shipbubble category" value={category} options={categories} onChange={v => onChange({ shipbubbleCategoryId: v, shipbubbleBoxSizeId: box })} />
      <SelectField label="Shipbubble package size" value={box} options={boxes} onChange={v => onChange({ shipbubbleCategoryId: category, shipbubbleBoxSizeId: v })} />
      {(category || box) ? <Button label="Clear shipping choices" small variant="outline" onPress={() => onChange({ shipbubbleCategoryId: "", shipbubbleBoxSizeId: "" })} /> : null}
    </>}
  </View>;
}
