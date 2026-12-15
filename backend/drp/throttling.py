from rest_framework.throttling import UserRateThrottle


class SignedInRateThrottle(UserRateThrottle):
    """Limits how fast one signed-in person can call the API.

    Requests without a signed-in person are not counted. They all reach Django from the portal's own
    server, so counting them by address would make every visitor share one limit, and sign-in renewals
    could then fail for everyone at once.
    """

    def get_cache_key(self, request, view):
        if not (request.user and request.user.is_authenticated):
            return None
        return super().get_cache_key(request, view)
