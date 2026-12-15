from django.db import migrations

# The lists from the DRP screens (October 2026), which used to be written in the code
FIRST = {
    "donate_to": ["ICNA Sisters", "ICNA Relief", "ICNA Central", "ICCM", "Alfalah"],
    "donation_type": ["General Donation", "Zakat", "Fitrana", "Membership"],
    "project": [
        "Alduha Institute", "Seniors Support", "Annual Convention", "Any Relief Project", "Winter Relief", "OSP", "Others",
    ],
}


def add(apps, schema_editor):
    option = apps.get_model("donation", "DesignationOption")
    option.objects.using(schema_editor.connection.alias).bulk_create([
        option(field=field, name=name, position=position)
        for field, names in FIRST.items() for position, name in enumerate(names)
    ])


class Migration(migrations.Migration):
    dependencies = [("donation", "0005_designationoption")]
    operations = [migrations.RunPython(add, migrations.RunPython.noop)]
