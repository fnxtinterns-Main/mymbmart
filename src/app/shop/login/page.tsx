import { VisionAuthSuite } from '@/components/visionos/VisionAuthSuite';

export default function ShopPartnerLoginPage() {
  return <VisionAuthSuite initialView="login" initialRole="merchant" />;
}
