# Suppliers

The supplier list for the uinmgm workplace, served at https://uinmgmapp.github.io/suppliers/.

- Accounting (Procurement admin or accounting role) and Suppliers managers add and change suppliers; IT, GA and Procurement viewers can look them up.
- Four questions decide whether a supplier needs a review in eGRC: personal data, critical service, site access, system access.
  Such suppliers are sent to eGRC's Third parties (event `suppliers.supplier.saved`), where the GRC team tiers and assesses them.
- The review result (tier, rating, valid until) comes back every 30 minutes: core asks eGRC's `egrc_supplier_reviews` with a signed request and checks the signed answer.
- Procurement blocks or warns on purchase orders for suppliers whose review failed or is overdue (a Procurement setting).

Database: schema `srm` in uinmgm-core, migration `supabase/migrations/20261225340000_suppliers_procurement.sql` in the portal repository.
Build: `npm ci && npm run build`. Shared code in `src/shared` is copied from the portal repository's `packages/shared`.
