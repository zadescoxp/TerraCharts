import type { Metadata } from "next";
import Link from "next/link";
import { Legal, Mail } from "@/legal/Legal";
import { IMAGE, NAME, SOURCE } from "@/shell/site";

const description = "The rules for using TerraCharts, in plain words.";
export const metadata: Metadata = {
  title: "Terms of service",
  description,
  alternates: { canonical: "/terms" },
  openGraph: { type: "website", siteName: NAME, title: `Terms of service | ${NAME}`, description, url: "/terms", images: IMAGE },
};

export default function Page() {
  return (
    <Legal title="Terms of service">
      <p>
        These terms are between you and Kade &amp; Co. (“we”), who run TerraCharts at terracharts.kadeandco.xyz. By using the
        site you agree to them. If you do not agree, please do not use it.
      </p>

      <h2>What TerraCharts is</h2>
      <p>
        TerraCharts shows market data for crypto futures, perpetuals and options, and for stock perpetuals listed on
        crypto exchanges. It cannot place real trades, hold money or connect to your exchange account. Buy and sell buttons in
        the strategy builder only add example positions. Paper trading and algos use a practice balance: no order reaches an
        exchange, and their results are estimates. Real trades can turn out worse.
      </p>

      <h2>Not financial advice</h2>
      <p>
        Nothing here is financial, investment, legal or tax advice, or a suggestion to buy or sell. Greeks, payoffs,
        dealer positioning and similar figures are estimates from models. Derivatives can lose all the money you put in,
        and sometimes more. Your decisions are your own.
      </p>

      <h2>The data can be wrong</h2>
      <p>
        Prices and other data come from exchanges we do not control. They can be late, incomplete or wrong, and alerts can
        arrive late or not at all. Check with your exchange before you act on anything you see here.
      </p>

      <h2>Your account</h2>
      <ul>
        <li>You must be at least 18, and allowed to use this kind of service where you live.</li>
        <li>Give a correct email address and keep your sign-in details to yourself.</li>
        <li>Tell us if you think someone else has used your account.</li>
        <li>What you save stays yours. You let us store it so that we can show it to you.</li>
      </ul>
      <p>The <Link href="/privacy">privacy policy</Link> says what we keep and how to delete it.</p>

      <h2>Fair use</h2>
      <p>Please do not:</p>
      <ul>
        <li>overload the site, get around its request limits, or collect data from it with bots;</li>
        <li>try to reach other people’s accounts or data;</li>
        <li>resell the data shown here, which belongs to the exchanges;</li>
        <li>use the site to break the law, or where sanctions forbid it.</li>
      </ul>
      <p>
        Looking for security problems is welcome if you use your own account, do no harm, and tell us privately first.
      </p>

      <h2>Open source</h2>
      <p>
        The <a href={SOURCE}>TerraCharts code</a> is open source under the Apache License 2.0. That license, not these
        terms, covers what you do with the code, including running your own copy. It does not cover the TerraCharts name
        and logo, beyond saying where the code came from, or the names and logos of exchanges and tokens, which belong
        to their owners. Exchanges have their own rules for using their data.
      </p>

      <h2>Changes and interruptions</h2>
      <p>
        We may change, pause or end any part of the site. We may limit or close an account that breaks these terms. If we
        plan to end the service, we will try to give you time to download what you saved.
      </p>

      <h2>No guarantees</h2>
      <p>
        The site is provided as it is, without promises that it will be accurate, always available, or right for what you
        need. As far as the law allows, we are not liable for trading losses, lost profits, lost data, or any indirect loss
        that comes from using the site or not being able to use it.
      </p>
      <p>
        Nothing in these terms removes rights you have by law, or limits liability where the law does not allow that.
      </p>

      <h2>Changes to these terms</h2>
      <p>
        If we change these terms, we update this page and its date. If you keep using the site after that, the new terms
        apply.
      </p>

      <h2>Contact</h2>
      <p>Questions? Write to <Mail />.</p>
    </Legal>
  );
}
