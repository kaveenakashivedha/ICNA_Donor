from django.urls import path
from rest_framework_simplejwt.views import TokenRefreshView

from core.views.auth import DevLoginView, SignOutView, TokenExchangeView

urlpatterns = [
    path("token-exchange/", TokenExchangeView.as_view(), name="token-exchange"),
    path("dev-login/", DevLoginView.as_view(), name="dev-login"),
    path("refresh/", TokenRefreshView.as_view(), name="token-refresh"),
    path("sign-out/", SignOutView.as_view(), name="sign-out"),
]
