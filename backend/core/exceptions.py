from rest_framework.exceptions import APIException
from rest_framework.views import exception_handler
from rest_framework.response import Response
from rest_framework import status
import logging

logger = logging.getLogger(__name__)


class Conflict(APIException):
    """The record is no longer in the state this action needs."""

    status_code = status.HTTP_409_CONFLICT


def drp_exception_handler(exc, context):
    response = exception_handler(exc, context)
    if response is not None:
        detail = response.data
        if isinstance(detail, dict) and set(detail) == {"detail"}:
            detail = detail["detail"]
            if isinstance(detail, list) and len(detail) == 1:
                detail = detail[0]
        response.data = {
            "error": {
                "status": response.status_code,
                "detail": detail,
            }
        }
    return response
