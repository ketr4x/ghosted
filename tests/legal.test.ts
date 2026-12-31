import { describe, expect, it } from "vitest";
import { renderPrivacyPage, renderTermsPage } from "../worker/legal";

describe("Server-rendered legal pages", () => {
  it("renders a complete, Google-compliant Privacy Policy page", () => {
    const html = renderPrivacyPage({
      origin: "https://ghosted.example",
      supportEmail: "privacy@ghosted.example",
    });

    expect(html).toContain("<!doctype html>");
    expect(html).toContain("<h1>Privacy Policy</h1>");
    expect(html).toContain("https://ghosted.example");
    expect(html).toContain("Google API Services User Data Policy");
    expect(html).toContain("Limited Use");
    expect(html).toContain("openid");
    expect(html).toContain("Delete account");
    expect(html).toContain("https://myaccount.google.com/permissions");
    expect(html).toContain("mailto:privacy@ghosted.example");
    expect(html).toContain("GDPR");
    expect(html).toContain("30 minutes");
    expect(html).toContain("Cloudflare");
  });

  it("escapes untrusted origin or email values and renders Terms of Service", () => {
    const html = renderTermsPage({
      origin: 'https://ghosted.example/"<script>',
    });

    expect(html).toContain("<h1>Terms of Service</h1>");
    expect(html).not.toContain("<script>");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain('href="/privacy"');
    expect(html).toContain('href="/third-party-notices.txt"');
  });
});
