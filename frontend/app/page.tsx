import { ClientEffects } from "@/components/landing/ClientEffects";
import { Features } from "@/components/landing/Features";
import { Footer } from "@/components/landing/Footer";
import { Hero } from "@/components/landing/Hero";
import { Ribbons } from "@/components/landing/Ribbons";

export default function LandingPage() {
  return (
    <>
      <Hero />
      <Ribbons />
      <Features />
      <Footer />
      <ClientEffects />
    </>
  );
}
