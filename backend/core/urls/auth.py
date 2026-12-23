from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from core.views.auth import DevLoginView, EntraFinishView, EntraStartView, SignOutView, TokenExchangeView

urlpatterns = [
    path("token-exchange/", TokenExchangeView.as_view(), name="token-exchange"),
    path("entra/", EntraStartView.as_view(), name="entra-start"),
    path("entra/finish/", EntraFinishView.as_view(), name="entra-finish"),
    path("dev-login/", DevLoginView.as_view(), name="dev-login"),
    path("refresh/", TokenRefreshView.as_view(), name="token-refresh"),
    path("sign-out/", SignOutView.as_view(), name="sign-out"),
]
