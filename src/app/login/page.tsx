import { VisionAuthSuite } from '@/components/visionos/VisionAuthSuite';

export default function LoginPage() {
  return <VisionAuthSuite initialView="login" initialRole="customer" />;
}
