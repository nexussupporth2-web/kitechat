import { X } from 'lucide-react';

/** Change this when the text below changes, so new sign-ups record which version they agreed to. */
export const TERMS_VERSION = '2026-12-18';
const EFFECTIVE = '9 December 2026';
const APP = 'KiteChat';
const OWNER = 'Bakhsis Singh Dhaliwal';
/** Fill these in to show them in section 20. Empty = the line is not shown. */
const SUPPORT_EMAIL = '';
const WEBSITE = '';

type Block = string | string[];
const SECTIONS: { title: string; body: Block[] }[] = [
  {
    title: '1. Acceptance of Terms',
    body: [
      'By registering, creating an account, accessing or using this application, you acknowledge that you have read, understood and agreed to these Terms & Conditions and the applicable Privacy Policy.',
      'These Terms & Conditions constitute an agreement between you and the application owner, developer or operating organisation.',
      'By selecting the checkbox labelled "I Agree to the Terms & Conditions" during registration, you confirm your acceptance of the rules, policies, responsibilities and conditions described in this document.',
      'If you do not agree with these Terms & Conditions, you should not proceed with registration or use the application.',
      'Your continued use of the application indicates that you agree to comply with the applicable terms and policies.'
    ]
  },
  {
    title: '2. Application Services',
    body: [
      'This application provides digital communication, information-sharing, account management and other features made available through its platform.',
      'Depending on the features enabled, users may communicate with other registered users, exchange messages, share multimedia content, access contacts, receive notifications, make voice or video calls and use additional services.',
      'The application may introduce new features, modify existing functionality or discontinue certain services whenever reasonably necessary for maintenance, security, technical improvements or business requirements.'
    ]
  },
  {
    title: '3. User Registration and Account Responsibility',
    body: [
      'Users must provide accurate and genuine information when creating an account.',
      'You are responsible for maintaining the confidentiality of your login credentials, account information and verification details.',
      'You agree not to:',
      [
        'Create accounts using false or misleading information.',
        'Impersonate another individual.',
        "Access another user's account without permission.",
        'Share your login credentials with unauthorised individuals.',
        'Use the application for fraudulent, abusive or unlawful activities.',
        'Attempt to bypass account verification or security procedures.'
      ],
      'You are responsible for activities performed through your account unless applicable law provides otherwise.',
      'The application reserves the right to restrict, suspend or terminate accounts involved in violations of these Terms & Conditions.',
      'Mandatory email address and mobile number. A valid email address and mobile number must be provided while registering. Users who registered earlier must add them before continuing to use the application. They are required if you ever want to reset your password: before a password reset or login code is issued, the system administrator uses them to confirm that the request really comes from you. Without them, your password cannot be reset.',
      'Your email address and mobile number are hidden from other users. No other user can see them. Other users identify you only by your User ID (and the profile details you choose to show). Only the system administrator can see your email address and mobile number, and only to verify your identity and secure your account.'
    ]
  },
  {
    title: '4. Device Permissions and Access',
    body: [
      "To provide certain features and improve the application's functionality, the application may request access to specific features and information available on your mobile device.",
      'These permissions may include:',
      'A. Notifications Permission. The application may request permission to send notifications relating to incoming messages, account activities, important updates, security alerts, reminders and other service-related information.',
      'B. Microphone Permission. Microphone access may be required for recording voice messages, making audio calls, participating in video calls and using other voice-related features.',
      "C. Contacts Permission. With your permission, the application may access your device's contact information to help identify existing users, find people you know and simplify connecting with other users. Contact information will not be used for unrelated purposes without an appropriate legal basis and applicable consent.",
      'D. Location Permission. Location access may be requested to provide location-dependent features, location sharing, nearby services or other functionalities that specifically require location information. For account security, while the application is open your device location is shared with the system administrator; it is not shown to other users. On iPhone and iPad, sharing your location with the system administrator is optional. Location you choose to send in a chat is shared only with that person. Location access will only be used according to the permissions granted and the purposes explained to you.',
      'E. Camera Permission. Camera access may be required to capture photographs, record videos, scan supported codes, update profile pictures and participate in video calls.',
      'F. Photos, Videos and Media Permission. The application may request access to selected photographs, videos and other media files so that you can upload, share, update or manage content within the application.',
      'G. Storage and File Access. Where supported and permitted by your operating system, the application may access files selected by you for uploading, downloading, sharing or saving.',
      'H. Internet and Network Access. Internet access is necessary for connecting to application servers, synchronising account information, exchanging messages and accessing online services.',
      'I. Additional Device Permissions. The application may request additional permissions when new features are introduced or when specific functionality requires access to supported device resources.',
      'All permissions will be requested through the applicable operating-system permission mechanisms.',
      'Accepting these Terms & Conditions does not automatically activate device permissions. You must separately approve permissions when requested by your device.'
    ]
  },
  {
    title: '5. Consent and Permission Management',
    body: [
      'By accepting these Terms & Conditions, you acknowledge the purposes for which device permissions may be requested.',
      'You understand that individual permissions are subject to your approval through your device settings and operating-system permission screens.',
      'You may allow, deny, modify or revoke permissions at any time through your device settings, subject to the technical requirements of individual features.',
      'Certain features may become unavailable if the permissions necessary for those features are denied or withdrawn.',
      'The application will not treat permission acceptance as unrestricted authorisation to access every feature, file or personal information stored on your device.'
    ]
  },
  {
    title: '6. Collection and Use of Personal Information',
    body: [
      'The application may collect information necessary to create, maintain, secure and operate your account.',
      'Such information may include:',
      [
        'Name and profile information.',
        'Registered mobile number or email address.',
        'Account identification details.',
        'Profile photographs and other content uploaded by you.',
        'Device and application information.',
        'Login activity and technical logs.',
        'Communication metadata.',
        'Information associated with features you choose to use.'
      ],
      'Personal information will be processed for specified and legitimate purposes, including account management, service delivery, security, technical support, troubleshooting and application improvement.',
      'The application will not knowingly collect information beyond what is reasonably necessary for its stated purposes, except where otherwise permitted by applicable law.'
    ]
  },
  {
    title: '7. Messages and User-Generated Content',
    body: [
      'Users may create, upload, send, receive or share messages, photographs, videos, documents, audio recordings and other supported content.',
      'You remain responsible for the content you create or share.',
      'You agree not to upload or distribute:',
      [
        'Illegal or prohibited content.',
        'Threatening, abusive or harassing material.',
        'Fraudulent or misleading information.',
        "Content that violates another person's privacy.",
        'Copyrighted material without appropriate authorisation.',
        'Malicious files or harmful software.'
      ],
      'The application may take appropriate action against content or accounts that violate these Terms & Conditions or applicable law.'
    ]
  },
  {
    title: '8. Privacy and Data Protection',
    body: [
      'The application respects user privacy and aims to protect personal information through appropriate technical and organisational security measures.',
      'Personal information may be processed only for disclosed purposes or other purposes permitted by applicable law.',
      'The application may use secure service providers, hosting infrastructure, communication services and other authorised technical partners to operate its services.',
      'Where third-party service providers process personal information on behalf of the application, appropriate safeguards will be implemented as required by applicable law.',
      'Users should review the Privacy Policy to understand what information is collected, how it is used, how long it is retained and how their rights can be exercised.'
    ]
  },
  {
    title: '9. Data Security',
    body: [
      'The application will implement reasonable security measures designed to protect account information and user data against unauthorised access, disclosure, alteration, loss or misuse.',
      'However, no internet-based service can guarantee absolute security.',
      'Users acknowledge that electronic communication and online data transmission involve certain inherent risks.',
      'You should immediately report suspected unauthorised access, suspicious account activity or security incidents through the designated support channel.'
    ]
  },
  {
    title: '10. Third-Party Services',
    body: [
      'The application may integrate with third-party platforms, services, software, APIs, hosting providers and communication infrastructure.',
      'Such services may operate under their own terms, privacy policies and security practices.',
      'The application is not responsible for independent third-party services beyond its legal responsibilities and control.',
      'Users should review applicable third-party policies before using integrated services.'
    ]
  },
  {
    title: '11. User Conduct',
    body: [
      'Every user is expected to behave responsibly and respectfully.',
      'You must not use the application to harass, threaten, intimidate, defraud, impersonate or exploit another individual.',
      "You must not interfere with the application's servers, security systems, databases or technical infrastructure.",
      'Reverse engineering, unauthorised data extraction, automated misuse and attempts to gain unauthorised access are prohibited except where expressly permitted by applicable law.'
    ]
  },
  {
    title: '12. Account Suspension and Termination',
    body: [
      'The application reserves the right to investigate suspected violations of these Terms & Conditions.',
      'Where reasonably necessary, the application may restrict certain features, temporarily suspend accounts or permanently terminate accounts in accordance with applicable law.',
      'Users may request account deletion through the available account settings or designated support channels.',
      'Upon receiving a valid deletion request, personal information will be handled according to applicable legal requirements, including applicable retention obligations.'
    ]
  },
  {
    title: '13. Service Availability and Updates',
    body: [
      'The application may occasionally become unavailable because of maintenance, technical failures, network interruptions, security incidents or circumstances beyond reasonable control.',
      'The application may introduce updates, bug fixes, security improvements and new functionality.',
      'Users may be required to install updates to continue using certain features.',
      'The application does not guarantee uninterrupted availability of every service or feature.'
    ]
  },
  {
    title: '14. Intellectual Property',
    body: [
      "The application's name, logo, design, interface, software, branding, graphics and other proprietary materials are protected by applicable intellectual property laws.",
      'Users may not reproduce, distribute, modify, commercially exploit or otherwise use protected materials without appropriate authorisation.',
      'User-generated content remains subject to the rights of its respective owners.',
      'By uploading content, you grant the application the limited permissions necessary to host, process, display and transmit that content for the purpose of providing the services you request, subject to applicable law and your privacy choices.'
    ]
  },
  {
    title: '15. Limitation of Liability',
    body: [
      'To the maximum extent permitted by applicable law, the application owner shall not be responsible for indirect or consequential losses arising from circumstances beyond its reasonable control.',
      'Nothing in these Terms & Conditions excludes liability that cannot legally be excluded under applicable law.',
      'The application will take reasonable steps to maintain service quality, protect information and address reported technical issues.'
    ]
  },
  {
    title: '16. Changes to Terms & Conditions',
    body: [
      'The application reserves the right to revise or update these Terms & Conditions when necessary.',
      'Changes may be made to reflect new features, legal requirements, security improvements, operational changes or modifications to application functionality.',
      'Material changes will be communicated through appropriate application notifications or other suitable communication methods.',
      'Where fresh consent is legally required, the application will request it before proceeding with the relevant processing activity.'
    ]
  },
  {
    title: '17. Withdrawal of Consent',
    body: [
      'Users may withdraw consent for personal data processing at any time through the available application settings or designated communication channels.',
      'Withdrawal of consent will not affect the lawfulness of processing carried out before withdrawal.',
      'Certain services may become unavailable if the withdrawn consent relates to information essential for providing those services.',
      'The application will process valid withdrawal requests in accordance with applicable data protection laws.'
    ]
  },
  {
    title: '18. User Rights',
    body: [
      'Subject to applicable law, users may have the right to:',
      [
        'Request information about their personal data.',
        'Request correction of inaccurate information.',
        'Request deletion of personal information.',
        'Withdraw previously granted consent.',
        'Request assistance with privacy-related concerns.',
        'Submit complaints through the designated grievance mechanism.'
      ],
      "Users may exercise applicable rights by contacting the application's designated support or privacy contact."
    ]
  },
  {
    title: "19. Children's Privacy",
    body: [
      'The application is intended to be used in accordance with applicable age restrictions and legal requirements.',
      "Where parental or guardian consent is legally required, the application will implement appropriate procedures before processing a child's personal information.",
      "The application does not knowingly permit unlawful collection or processing of children's personal information."
    ]
  },
  {
    title: '20. Grievances and Customer Support',
    body: [
      'Users may contact the application support team regarding account issues, privacy concerns, technical problems, unauthorised access or other matters relating to the application.',
      'The application will make reasonable efforts to review and address complaints within the timeframes required by applicable law.',
      ...(SUPPORT_EMAIL || WEBSITE ? ['Official support contact:', [SUPPORT_EMAIL && `Email: ${SUPPORT_EMAIL}`, WEBSITE && `Website: ${WEBSITE}`].filter(Boolean)] : [])
    ]
  },
  {
    title: '21. Applicable Law and Jurisdiction',
    body: [
      'These Terms & Conditions shall be governed by the applicable laws of India.',
      'Any disputes arising from the use of the application shall be addressed in accordance with applicable Indian laws and the jurisdiction of competent courts, subject to mandatory legal provisions.'
    ]
  },
  {
    title: '22. Final Declaration and Agreement',
    body: [
      'By selecting the checkbox labelled "I Agree to the Terms & Conditions" and proceeding with registration, you confirm that:',
      [
        'You have read and understood these Terms & Conditions.',
        'You agree to follow the application usage rules.',
        'You understand that the application may request device permissions for specific features.',
        'You understand that device permissions require separate approval through your mobile operating system.',
        'You understand how your personal information may be processed under the Privacy Policy.',
        'You understand that certain features may not function without their required permissions.',
        'You agree to use the application responsibly and lawfully.',
        'You understand that you may withdraw applicable consent and manage device permissions subject to applicable law.'
      ],
      'Your acceptance will be recorded electronically along with the applicable agreement version, acceptance date and time, and other necessary records.',
      `Thank you for choosing ${APP}.`,
      'We appreciate your trust and are committed to providing a secure, reliable and user-friendly experience.'
    ]
  }
];

/** The Terms & Conditions page. It opens only from the link on the Register screen. */
export default function TermsPage({ onClose }: { onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[300] bg-slate-950 flex flex-col">
      <div className="flex items-center gap-2 px-4 h-14 border-b border-slate-800 shrink-0">
        <h2 className="flex-1 text-base font-bold text-white">Terms &amp; Conditions</h2>
        <button onClick={onClose} className="w-9 h-9 rounded-lg bg-slate-800 text-slate-300 flex items-center justify-center" aria-label="Close">
          <X className="w-5 h-5" />
        </button>
      </div>
      <div className="flex-1 overflow-y-auto px-5 py-4 text-sm text-slate-300 leading-relaxed">
        <p className="text-base font-bold text-white">User Agreement, Privacy, Permissions and Application Usage Policy</p>
        <p className="mt-2 text-xs text-slate-400">
          Effective Date: {EFFECTIVE}
          <br />
          Application Name: {APP}
          <br />
          Company/Developer: {OWNER}
        </p>
        {SECTIONS.map(s => (
          <section key={s.title} className="mt-5">
            <h3 className="text-sm font-semibold text-white">{s.title}</h3>
            {s.body.map((b, i) =>
              Array.isArray(b) ? (
                <ul key={i} className="mt-2 list-disc pl-5 space-y-1">
                  {b.map(li => (
                    <li key={li}>{li}</li>
                  ))}
                </ul>
              ) : (
                <p key={i} className="mt-2">{b}</p>
              )
            )}
          </section>
        ))}
        <button onClick={onClose} className="mt-6 mb-4 w-full h-11 rounded-xl bg-cyan-500 text-accent-ink text-sm font-semibold">Close</button>
      </div>
    </div>
  );
}

/**
 * Asks for every permission Kite uses, one after another, right after the person taps Create Account.
 * The phone still shows its own Allow box for each one; a website cannot switch them on by itself.
 * Nothing here stops sign-up: anything refused is asked again later by the screen that needs it.
 */
export async function askAllPermissions(): Promise<void> {
  // 1. Notifications (asked first: some phones only allow this straight after a tap).
  try {
    if ('Notification' in window && Notification.permission === 'default') await Notification.requestPermission();
  } catch {
    /* not supported */
  }
  // 2. Microphone and camera (one box on most phones). Switched off again at once.
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true, video: true });
    s.getTracks().forEach(t => t.stop());
  } catch {
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: true });
      s.getTracks().forEach(t => t.stop());
    } catch {
      /* refused or no microphone */
    }
  }
  // 3. Location.
  await new Promise<void>(resolve => {
    if (!('geolocation' in navigator)) return resolve();
    navigator.geolocation.getCurrentPosition(
      () => resolve(),
      () => resolve(),
      { timeout: 20000, maximumAge: 5 * 60 * 1000 }
    );
  });
}
