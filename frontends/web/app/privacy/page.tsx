import type { Metadata } from 'next';
import Link from 'next/link';

export const metadata: Metadata = {
  title: 'Privacy Policy · Nabz',
  description: 'What personal and health data Nabz collects, why, who it is shared with, and your rights.'
};

// Draft pending legal review: bracketed items must be filled in by the company
// and the text checked by a lawyer before public launch. Keep it in step with
// what the apps actually collect (app.config.js permissions) and with the
// Play Store Data Safety form.
const VERSION = '0.9 (draft, 25 December 2026)';

const SECTIONS: Array<{ id: string; title: string; body: Array<string | string[]> }> = [
  {
    id: 'who',
    title: '1. Who we are',
    body: [
      'This policy covers the Nabz app, the Nabz Partner app and this website, operated by [Company legal name], [registered address] ("Nabz", "we"). We are the data fiduciary for your personal data under the Digital Personal Data Protection Act, 2023 (DPDP Act).'
    ]
  },
  {
    id: 'collect',
    title: '2. What we collect',
    body: [
      [
        'Account details: your name, phone number, email address, and your Google account name and email if you sign in with Google. We never see your Google password.',
        'Addresses and location: the delivery and visit addresses you save. The Nabz app uses your location only while you use it, to find nearby services and fill in your address.',
        'Health information you give us: prescriptions, lab test orders and reports, care notes from visits, and details you add about the person receiving care.',
        'Orders, bookings and payments: what you order or book, prices, coupons, and payment status. Card, UPI and bank details are handled by our payment provider, Razorpay; Nabz does not store them.',
        'Messages and calls: chats with your pharmacy, professional or support, and in-app voice calls (we do not record calls).',
        'Photos you choose to share: prescription photos, a profile photo, and, for partners, posts and verification documents.',
        'Device information: the app version, device model and a notification token so we can send order and visit alerts.'
      ],
      'For partners we also collect identity and licence documents, bank details for payouts, and, while you are online in the Nabz Partner app, your location (including when the app is in the background) so customers can be matched to you and see you arrive.'
    ]
  },
  {
    id: 'why',
    title: '3. Why we use it',
    body: [
      [
        'To run your orders, visits and lab tests, and to show the partner what they need to serve you.',
        'To take payments, issue invoices and pay partners.',
        'To keep you and partners safe: verifying partners, preventing fraud and abuse, and responding to SOS alerts.',
        'To send you service messages (order updates, visit reminders, refill reminders you set up).',
        'To meet legal duties, such as pharmacy prescription records and tax records.'
      ],
      'We do not sell your data, and we do not use your health information for advertising.'
    ]
  },
  {
    id: 'share',
    title: '4. Who we share it with',
    body: [
      [
        'The partner serving you: your name, phone number, address and the details of your order or visit, around the time of the order or visit. A pharmacy also sees the prescription you upload for that order.',
        'Service providers who work for us under contract: Amazon Web Services (hosting and file storage, in India), our database provider, Razorpay (payments), Google (sign-in and notifications), and our SMS and email providers.',
        'People you choose: family members you add to your account can see the bookings and orders you share with them.',
        'Authorities, when the law requires it.'
      ]
    ]
  },
  {
    id: 'security',
    title: '5. How we protect it',
    body: [
      'Data is encrypted in transit and at rest. Uploaded files are private and opened only through short-lived links; prescriptions, reports and partner uploads are checked for malware. Staff access is limited to people who need it, needs two-step sign-in, and is logged. On Android, the Nabz app blocks screenshots while a prescription, delivery code or lab order is on screen and keeps no device backup of app data.'
    ]
  },
  {
    id: 'keep',
    title: '6. How long we keep it',
    body: [
      'We keep your account data while your account is open. Uploads that are never used are deleted within a day. When you delete your account, your identity and contact details are erased; records the law requires us to keep (such as invoices and pharmacy registers) and your health records kept as your medical history are retained for [retention period], then deleted.'
    ]
  },
  {
    id: 'rights',
    title: '7. Your rights',
    body: [
      [
        'See and correct your details in the app, under Account.',
        'Delete your account in the app or at /account/delete.',
        'Withdraw consent for anything that relies on it, such as notifications, location or the camera, in your phone settings.',
        'Ask for a summary of your data, or nominate someone to act for you, by writing to our grievance officer.',
        'Complain to the Data Protection Board of India if you are not satisfied with our answer.'
      ]
    ]
  },
  {
    id: 'children',
    title: '8. Children',
    body: ['Accounts are for people aged 18 and over. A parent or guardian can book care or order medicines for a child from their own account.']
  },
  {
    id: 'contact',
    title: '9. Grievance officer',
    body: ['[Name], [email], [phone]. We acknowledge within 24 hours and aim to resolve within 15 days.']
  },
  {
    id: 'changes',
    title: '10. Changes to this policy',
    body: ['We will show any new version in the app before it applies.']
  }
];

export default function PrivacyPage() {
  return (
    <article className="card" style={{ marginTop: 20, padding: 28, maxWidth: 820, lineHeight: 1.6 }}>
      <h1 style={{ marginTop: 0 }}>Privacy Policy</h1>
      <p className="muted">Version {VERSION}. Read with our <Link href="/terms" className="link">Terms and Conditions</Link>.</p>
      <nav aria-label="Sections" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, margin: '12px 0 20px' }}>
        {SECTIONS.map((s) => <a key={s.id} href={`#${s.id}`} className="pill">{s.title.replace(/^\d+\.\s/, '')}</a>)}
      </nav>
      {SECTIONS.map((s) => (
        <section key={s.id} id={s.id} style={{ scrollMarginTop: 80 }}>
          <h2 style={{ fontSize: 20, marginTop: 24 }}>{s.title}</h2>
          {s.body.map((b, i) => (Array.isArray(b)
            ? <ul key={i}>{b.map((li) => <li key={li}>{li}</li>)}</ul>
            : <p key={i}>{b}</p>))}
        </section>
      ))}
    </article>
  );
}
