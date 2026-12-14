import uuid

from django.db import migrations, models

GATEWAYS = [("stripe", "Stripe"), ("paypal", "PayPal"), ("moneris", "Moneris"), ("zeffy", "Zeffy")]


def gateway_field():
    return models.CharField(choices=GATEWAYS, default="stripe", max_length=20)


class Migration(migrations.Migration):

    dependencies = [
        ("payment", "0002_paymentoutboxevent"),
    ]

    operations = [
        migrations.RenameField("paymentintent", "stripe_payment_intent_id", "provider_payment_id"),
        migrations.RenameField("paymentintent", "stripe_checkout_session_id", "provider_session_id"),
        migrations.RenameField("paymentrefund", "stripe_refund_id", "provider_refund_id"),
        migrations.RenameField("recurringschedule", "stripe_subscription_id", "provider_subscription_id"),
        migrations.RenameField("paymentdispute", "stripe_dispute_id", "provider_dispute_id"),
        migrations.RenameField("reconciliationentry", "stripe_payout_id", "provider_payout_id"),
        migrations.RenameField("reconciliationentry", "stripe_balance_transaction_id", "provider_transaction_id"),
        migrations.AddField("paymentintent", "gateway", gateway_field()),
        migrations.AddField("recurringschedule", "gateway", gateway_field()),
        migrations.AddField("reconciliationentry", "gateway", gateway_field()),
        migrations.AddField("paymentintent", "donor_name", models.CharField(blank=True, max_length=255)),
        migrations.AddField("paymentintent", "donor_email", models.EmailField(blank=True, max_length=254)),
        migrations.AlterField(
            "paymentintent", "provider_payment_id", models.CharField(blank=True, max_length=255, null=True)
        ),
        migrations.AlterField(
            "paymentintent",
            "status",
            models.CharField(
                choices=[
                    ("pending", "Pending"),
                    ("succeeded", "Succeeded"),
                    ("failed", "Failed"),
                    ("cancelled", "Cancelled"),
                    ("partially_refunded", "Partially refunded"),
                    ("refunded", "Refunded"),
                ],
                default="pending",
                max_length=20,
            ),
        ),
        migrations.AddIndex(
            "paymentintent",
            models.Index(fields=["status", "created_at"], name="payment_int_status_idx"),
        ),
        migrations.AddConstraint(
            "paymentintent",
            models.UniqueConstraint(
                fields=("gateway", "provider_payment_id"), name="payment_unique_provider_payment"
            ),
        ),
        migrations.AddConstraint(
            "paymentintent",
            models.UniqueConstraint(
                condition=~models.Q(provider_session_id=""),
                fields=("gateway", "provider_session_id"),
                name="payment_unique_provider_session",
            ),
        ),
        migrations.CreateModel(
            name="WebhookEvent",
            fields=[
                ("id", models.UUIDField(default=uuid.uuid4, editable=False, primary_key=True, serialize=False)),
                ("gateway", models.CharField(choices=GATEWAYS, max_length=20)),
                ("event_id", models.CharField(max_length=255)),
                ("event_type", models.CharField(max_length=100)),
                (
                    "status",
                    models.CharField(
                        choices=[
                            ("received", "Received"),
                            ("processed", "Processed"),
                            ("ignored", "Ignored"),
                            ("failed", "Failed"),
                        ],
                        default="received",
                        max_length=20,
                    ),
                ),
                ("last_error", models.TextField(blank=True)),
                ("received_at", models.DateTimeField(auto_now_add=True)),
                ("processed_at", models.DateTimeField(blank=True, null=True)),
            ],
            options={"db_table": "webhook_events", "ordering": ["-received_at"]},
        ),
        migrations.AddConstraint(
            "webhookevent",
            models.UniqueConstraint(fields=("gateway", "event_id"), name="webhook_unique_event"),
        ),
    ]
