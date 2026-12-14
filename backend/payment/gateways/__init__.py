"""
Payment gateways. To add one, write a class with the same methods as StripeGateway
and list it here. Nothing outside this package should know how a gateway works.
"""
from payment.gateways.base import GatewayError, GatewayNotConfigured, GatewayRefused, InvalidWebhook
from payment.gateways.stripe_gateway import StripeGateway
from payment.models import Gateway

GATEWAYS = {Gateway.STRIPE: StripeGateway()}


def get_gateway(name):
    return GATEWAYS[name]


__all__ = ["GATEWAYS", "GatewayError", "GatewayNotConfigured", "GatewayRefused", "InvalidWebhook", "get_gateway"]
