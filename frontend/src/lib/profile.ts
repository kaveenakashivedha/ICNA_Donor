export type Profile = {
  email: string;
  first_name: string;
  last_name: string;
  street: string;
  city: string;
  province: string;
  postal_code: string;
  country: string;
};

// Emails a donor can turn off. Refunds, cancellations and requests for changes are always sent.
export const EMAIL_PREFERENCES = [
  { name: "donation_confirmation", label: "Thank-you emails", description: "When a donation is received or an offline gift is approved." },
  { name: "receipt_issued", label: "Tax receipt ready", description: "When a new receipt can be downloaded." },
  { name: "volunteer_confirmation", label: "Volunteer confirmations", description: "When you join or leave a shift." },
  { name: "volunteer_reminder", label: "Volunteer reminders", description: "Before a shift you joined." },
];
