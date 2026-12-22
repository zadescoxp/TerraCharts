import type { Metadata } from "next";
import { Legal, Mail } from "@/legal/Legal";
import { IMAGE, NAME, SOURCE } from "@/shell/site";

const description = "What TerraCharts stores, who handles it, and how to download or delete it.";
export const metadata: Metadata = {
  title: "Privacy policy",
  description,
  alternates: { canonical: "/privacy" },
  openGraph: { type: "website", siteName: NAME, title: `Privacy policy | ${NAME}`, description, url: "/privacy", images: IMAGE },
};

export default function Page() {
  return (
    <Legal title="Privacy policy">
      <p>
        TerraCharts is run by Kade &amp; Co. (“we”). This page covers terracharts.kadeandco.xyz. If you use a copy of
        TerraCharts run by someone else, their policy applies instead.
      </p>
      <ul>
        <li>You can use the chart, watchlist and option chain without an account.</li>
        <li>We do not sell your data, and there are no ads.</li>
        <li>Analytics stays off unless you allow it.</li>
        <li>We never ask for exchange keys, and the app cannot place real trades. Paper trades are practice only.</li>
      </ul>

      <h2>Without an account</h2>
      <p>
        Your layout, drawings, watchlist and settings are saved in your browser only. Clearing the site’s data in your
        browser removes them.
      </p>

      <h2>With an account</h2>
      <p>
        <a href="https://kinde.com">Kinde</a> handles sign-in. It stores your email address, your name and picture if you
        give them, and how you sign in. We never see your password. TerraCharts shows your name, email and picture while
        you are signed in, but does not copy them to its own database.
      </p>
      <p>
        Our database holds your Kinde user ID and what you save: workspaces, drawings, watchlist, alerts, option
        strategies, paper trades, algos and settings, including a display name if you set one. We use it only to give it back to you on your
        devices.
      </p>

      <h2 id="cookies">Cookies and browser storage</h2>
      <ul>
        <li><strong>Sign-in cookies</strong> are set when you sign in. They are needed to keep you signed in.</li>
        <li>
          <strong>Browser storage</strong> keeps the things listed under “Without an account”, a copy of what your account
          saves, and your answer about cookies.
        </li>
        <li>
          <strong>Analytics cookies</strong>, named _ga and _ga_ followed by an ID, are set only if you choose Allow. They
          last up to two years.
        </li>
      </ul>
      <p>
        If you allow analytics, Google Analytics tells us which pages are opened, the kind of device and browser, and the
        rough area a visit came from. Advertising features are off. Until you allow it, nothing is loaded from Google. If
        your browser sends the Global Privacy Control signal, we treat that as a no. To change your answer, use Cookie
        settings at the bottom of this page, or Settings, then General, in the terminal. Choosing Decline also deletes
        the cookies.
      </p>

      <h2>Your IP address</h2>
      <p>
        Every website receives your IP address. We keep it in memory for a while to limit how many requests one visitor
        can make. It can also appear in error logs, which are overwritten as they fill up.
      </p>
      <p>
        For live prices, your browser connects straight to the exchanges: Binance, Bybit, OKX, Deribit, Hyperliquid,
        Bitget and Gate. They see your IP address as they would if you visited them, and their own policies apply. We do
        not send them your name, email or account ID.
      </p>

      <h2>Who handles data for us</h2>
      <ul>
        <li><strong>Kinde</strong>: accounts and sign-in.</li>
        <li><strong>Microsoft Azure</strong>: our server and database, in India.</li>
        <li><strong>Google</strong>: analytics, only if you allow it.</li>
      </ul>
      <p>
        These companies may process data outside your country. We may also share data if the law requires it.
      </p>

      <h2>How long we keep it</h2>
      <p>
        We keep what you save until you delete it. Database backups are made daily and the newest seven are kept, so
        deleted data leaves them after about a week. Google Analytics keeps visit details for up to 14 months.
      </p>

      <h2>Your choices</h2>
      <p>
        In the terminal, open Settings, then Profile. <strong>Download</strong> gives you a copy of everything saved to your
        account. <strong>Delete</strong> removes your workspaces, drawings, alerts, paper
        trades, algos and settings.
      </p>
      <p>
        To delete the account itself, or to see, correct or object to how we use your data, write to <Mail />. We answer
        within 30 days. You can also complain to the data protection authority where you live.
      </p>
      <p>
        Where the law asks for a reason to use data, ours are: providing the service you signed up for, keeping it secure
        and working, and, for analytics, your permission.
      </p>

      <h2>Security</h2>
      <p>
        Connections are encrypted, and only we can access the server. No service is perfectly secure. The code is public, so
        anyone can check it: <a href={SOURCE}>see the source</a>. If you find a problem, please tell us privately at <Mail />.
      </p>

      <h2>Age</h2>
      <p>TerraCharts is for people aged 18 and over. We do not knowingly keep data about anyone younger.</p>

      <h2>Changes</h2>
      <p>
        If this policy changes, we update this page and its date. If we want to use your data in a new way that needs your
        permission, we ask first.
      </p>
    </Legal>
  );
}
