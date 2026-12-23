import type { Metadata } from "next";

import { ContactDeskForm } from "@/components/marketing";
import { env } from "@/lib/env";

export const metadata: Metadata = {
  title: "Contact",
  description: `Contact ${env.appName} for research access and programme guidance.`,
  alternates: { canonical: "/contact" },
};

export default function ContactPage() {
  return <ContactDeskForm />;
}
