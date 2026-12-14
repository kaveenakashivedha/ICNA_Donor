"""
Payment gateways. To add one, write a class with the same methods as StripeGateway
and list it here. Nothing outside this package should know how a gateway works.
Only a gateway that offers recurring gifts needs the schedule and card methods.
"""
from payment.gateways.base import GatewayError, GatewayNotConfigured, GatewayRefused, InvalidWebhook
from payment.gateways.paypal_gateway import PayPalGateway
from payment.gateways.stripe_gateway import StripeGateway
from payment.models import Gateway

GATEWAYS = {Gateway.STRIPE: StripeGateway(), Gateway.PAYPAL: PayPalGateway()}


def get_gateway(name):
    return GATEWAYS[name]


def configured_gateways():
    """The names of the gateways ICNA has set up, in the order donors see them."""
    return [name for name, gateway in GATEWAYS.items() if gateway.is_configured()]


__all__ = [
    "GATEWAYS", "GatewayError", "GatewayNotConfigured", "GatewayRefused", "InvalidWebhook", "configured_gateways",
    "get_gateway",
]
