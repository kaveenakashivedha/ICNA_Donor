"""Every email DRP sends, with its standard wording. Portal Administrators can change the wording, not the list."""
from dataclasses import dataclass


@dataclass(frozen=True)
class EmailType:
    key: str
    name: str
    description: str
    subject: str
    body: str
    # Values the wording may use, each with an example for previews
    variables: dict
    # The notification preference that turns this email off. Empty: always sent.
    preference: str = ""


GIFT = {"name": "Amina Yusuf", "amount": "$125.50", "date": "October 8, 2026", "gift": "ICNA Relief, Zakat"}
SHIFT = {
    "name": "Amina Yusuf", "job": "Registration desk", "event": "Community Food Drive",
    "date": "Saturday, October 17, 2026", "time": "2:00 p.m. to 5:00 p.m.", "place": "Oakville",
}
PORTAL = "https://portal.example.org/portal"

CATALOG = {
    e.key: e
    for e in [
        EmailType(
            "donation_confirmed", "Thank you for a donation", "Sent when an online payment is completed.",
            "Thank you for your donation of {{ amount }}",
            "Dear {{ name }},\n\nThank you for your donation of {{ amount }} on {{ date }}.\n\n"
            "Your gift: {{ gift }}\n\nYou can see your giving here:\n{{ link }}\n\n"
            "This email is not a tax receipt. We will email you when your official receipt is ready.",
            {**GIFT, "link": f"{PORTAL}/donations"}, "donation_confirmation",
        ),
        EmailType(
            "receipt_ready", "Tax receipt ready", "Sent when Finance issues one tax receipt.",
            "Your tax receipt {{ number }} is ready",
            "Dear {{ name }},\n\nYour tax receipt for {{ amount }}, given on {{ date }}, is ready.\n\n"
            "Receipt number: {{ number }}\n{{ replaces }}\n\nSign in to download it:\n{{ link }}",
            {**GIFT, "number": "ICNA-2026-000123",
             "replaces": "It replaces receipt ICNA-2026-000101, which is no longer valid.", "link": f"{PORTAL}/receipts"},
            "receipt_issued",
        ),
        EmailType(
            "receipts_ready", "Yearly tax receipts ready", "Sent once to each donor after Finance creates a year's receipts.",
            "Your {{ year }} tax receipts are ready",
            "Dear {{ name }},\n\nThank you for your giving in {{ year }}. Your tax receipts are ready: {{ count }}, "
            "for {{ amount }} in total.\n\nSign in to download them:\n{{ link }}",
            {"name": "Amina Yusuf", "year": "2026", "count": "3", "amount": "$450.00", "link": f"{PORTAL}/receipts"},
            "receipt_issued",
        ),
        EmailType(
            "receipt_cancelled", "Tax receipt cancelled", "Sent when Finance cancels a receipt without replacing it.",
            "Your tax receipt {{ number }} was cancelled",
            "Dear {{ name }},\n\nYour tax receipt {{ number }} for {{ amount }} was cancelled. "
            "Please do not use it for your taxes.\n\nReason: {{ reason }}",
            {"name": "Amina Yusuf", "number": "ICNA-2026-000123", "amount": "$125.50", "reason": "The donation was refunded."},
        ),
        EmailType(
            "refund_made", "Refund made", "Sent when all or part of an online donation is refunded.",
            "We refunded {{ refund }} of your donation",
            "Dear {{ name }},\n\nWe refunded {{ refund }} of your {{ amount }} donation from {{ date }}. "
            "Your bank usually shows it within 5 to 10 days.",
            {**GIFT, "refund": "$25.00"},
        ),
        EmailType(
            "offline_received", "Offline giving received", "Sent when a donor submits an offline gift or pledge.",
            "We received your offline {{ record }}",
            "Dear {{ name }},\n\nWe received the details of your offline {{ record }} of {{ amount }}. "
            "Our finance team will review them and email you the result.\n\nYou can see or change it here:\n{{ link }}",
            {"name": "Amina Yusuf", "record": "donation", "amount": "$125.50", "link": f"{PORTAL}/offline"},
            "donation_confirmation",
        ),
        EmailType(
            "offline_approved", "Offline giving approved", "Sent when Finance approves an offline gift or pledge.",
            "Your offline {{ record }} of {{ amount }} is confirmed",
            "Dear {{ name }},\n\nThank you. Our finance team confirmed your offline {{ record }} of {{ amount }}.\n\n{{ link }}",
            {"name": "Amina Yusuf", "record": "donation", "amount": "$125.50", "link": f"{PORTAL}/offline"},
            "donation_confirmation",
        ),
        EmailType(
            "offline_returned", "Offline giving needs a change", "Sent when Finance asks the donor to correct a record.",
            "Please check your offline {{ record }} of {{ amount }}",
            "Dear {{ name }},\n\nOur finance team needs a change before it can confirm your offline {{ record }} "
            "of {{ amount }}:\n\n{{ note }}\n\nYou can correct it here:\n{{ link }}",
            {"name": "Amina Yusuf", "record": "donation", "amount": "$125.50", "note": "Please add a photo of the cheque.",
             "link": f"{PORTAL}/offline"},
        ),
        EmailType(
            "offline_cancelled", "Offline giving cancelled", "Sent when Finance cancels an offline gift or pledge.",
            "Your offline {{ record }} of {{ amount }} was cancelled",
            "Dear {{ name }},\n\nOur finance team cancelled your offline {{ record }} of {{ amount }}.\n\nReason: {{ note }}",
            {"name": "Amina Yusuf", "record": "donation", "amount": "$125.50", "note": "We did not receive the cheque."},
        ),
        EmailType(
            "finance_review", "Offline giving to review (to Finance)", "Sent to Finance when a donor submits offline giving.",
            "Offline {{ record }} to review: {{ amount }}",
            "{{ donor }} submitted an offline {{ record }} of {{ amount }}.\n\nReview it here:\n{{ link }}",
            {"donor": "Amina Yusuf", "record": "donation", "amount": "$125.50", "link": "https://portal.example.org/staff/review"},
            "finance_review",
        ),
        EmailType(
            "volunteer_joined", "Volunteer shift confirmed", "Sent when someone joins a shift, or a coordinator adds them.",
            "You are signed up: {{ job }} on {{ date }}",
            "Dear {{ name }},\n\nThank you for volunteering. You are signed up for:\n\n{{ job }}, {{ event }}\n{{ date }}, {{ time }}\n"
            "{{ place }}\n\nIf you can no longer come, please leave the shift so someone else can take your place:\n{{ link }}",
            {**SHIFT, "link": f"{PORTAL}/volunteer"}, "volunteer_confirmation",
        ),
        EmailType(
            "volunteer_left", "Volunteer left a shift", "Sent when someone leaves a shift, or a coordinator removes them.",
            "You are no longer signed up: {{ job }} on {{ date }}",
            "Dear {{ name }},\n\nYou are no longer signed up for {{ job }}, {{ event }}, on {{ date }}, {{ time }}.\n\n"
            "You can find other shifts here:\n{{ link }}",
            {**SHIFT, "link": f"{PORTAL}/volunteer"}, "volunteer_confirmation",
        ),
        EmailType(
            "volunteer_reminder", "Volunteer shift reminder", "Sent the day before a shift.",
            "Reminder: {{ job }} on {{ date }}",
            "Dear {{ name }},\n\nYour volunteer shift is coming up:\n\n{{ job }}, {{ event }}\n{{ date }}, {{ time }}\n{{ place }}\n\n"
            "If you can no longer come, please leave the shift:\n{{ link }}",
            {**SHIFT, "link": f"{PORTAL}/volunteer"}, "volunteer_reminder",
        ),
        EmailType(
            "volunteer_changed", "Volunteer shift changed", "Sent to everyone signed up when a shift's time changes.",
            "Changed: your {{ job }} shift is now on {{ date }}",
            "Dear {{ name }},\n\nThe time of your volunteer shift changed. It is now:\n\n{{ job }}, {{ event }}\n{{ date }}, {{ time }}\n"
            "{{ place }}\n\nIf you can no longer come, please leave the shift:\n{{ link }}",
            {**SHIFT, "link": f"{PORTAL}/volunteer"},
        ),
        EmailType(
            "volunteer_cancelled", "Volunteer shift cancelled", "Sent to everyone signed up when a shift is cancelled.",
            "Cancelled: {{ job }} on {{ date }}",
            "Dear {{ name }},\n\nYour volunteer shift was cancelled:\n\n{{ job }}, {{ event }}\n{{ date }}, {{ time }}\n\n"
            "Reason: {{ reason }}\n\nYou can find other shifts here:\n{{ link }}",
            {**SHIFT, "reason": "The venue is closed that day.", "link": f"{PORTAL}/volunteer"},
        ),
    ]
}
