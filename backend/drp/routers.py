class ServiceDatabaseRouter:
    """
    Route each DRP service app to its own logical database.
    No cross-service table access is permitted.
    """

    PAYMENT_APPS = {"payment"}
    DONATION_APPS = {"donation"}
    # core + communication share drp-core-db (default)

    def db_for_read(self, model, **hints):
        if model._meta.app_label in self.PAYMENT_APPS:
            return "payment"
        if model._meta.app_label in self.DONATION_APPS:
            return "donation"
        return "default"

    def db_for_write(self, model, **hints):
        if model._meta.app_label in self.PAYMENT_APPS:
            return "payment"
        if model._meta.app_label in self.DONATION_APPS:
            return "donation"
        return "default"

    def allow_relation(self, obj1, obj2, **hints):
        # Relations only within the same database boundary
        db1 = self.db_for_read(obj1.__class__)
        db2 = self.db_for_read(obj2.__class__)
        return db1 == db2

    def allow_migrate(self, db, app_label, model_name=None, **hints):
        if app_label in self.PAYMENT_APPS:
            return db == "payment"
        if app_label in self.DONATION_APPS:
            return db == "donation"
        return db == "default"
