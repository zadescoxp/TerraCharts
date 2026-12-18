import { isPhone } from "@/core/phone";

/** Browser storage key of the working layout. Phones keep their own. */
export const layoutKey = () => (isPhone() ? "terra.layout.phone.v1" : "terra.layout.v1");
