from django.urls import path
from core.views.auth import TokenExchangeView, SignOutView

urlpatterns = [
    path("token-exchange/", TokenExchangeView.as_view(), name="token-exchange"),
    path("sign-out/", SignOutView.as_view(), name="sign-out"),
]
