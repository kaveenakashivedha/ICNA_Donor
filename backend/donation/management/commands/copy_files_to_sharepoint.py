from django.conf import settings
from django.core.files.storage import storages
from django.core.management.base import BaseCommand, CommandError
from django.utils.module_loading import import_string

from donation.models import OfflineGiving, TaxReceipt


class Command(BaseCommand):
    help = "Copy proof files and receipts saved before SharePoint was connected. Safe to repeat. Deletes nothing."

    def handle(self, *args, **options):
        if not settings.SHAREPOINT_CLIENT_SECRET:
            raise CommandError("SharePoint is not connected. Set the SHAREPOINT_ values first.")
        for model, field, url_field, alias in (
            (OfflineGiving, "proof_file", "sharepoint_document_url", "proofs"),
            (TaxReceipt, "pdf_file", "sharepoint_url", "receipts"),
        ):
            local = settings.LOCAL_FILES[alias]
            old, new = import_string(local["BACKEND"])(**local["OPTIONS"]), storages[alias]
            copied = missing = 0
            for record in model.objects.exclude(**{field: ""}).filter(**{url_field: ""}):
                name = getattr(record, field).name
                if not new.exists(name):
                    if not old.exists(name):
                        missing += 1
                        self.stderr.write(f"Not found here: {name}")
                        continue
                    with old.open(name) as file:
                        new._save(name, file)  # Keeps the exact name the record already has
                    copied += 1
                model.objects.filter(id=record.id).update(**{url_field: new.web_url(name)})
            self.stdout.write(f"{alias}: {copied} copied, {missing} not found.")
