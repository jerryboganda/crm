'use client';

import { useState } from 'react';
import CatalogueImport from './catalogue-import';
import { Empty } from './empty';
import { Page } from './frame';
import { Icon } from './icons';
import { usePreferences, useText } from './preferences';
import { ProductForm } from './product-form';
import { useWorkspace } from './session';
import { StockList } from './stock-list';

export function Catalogue() {
  const t = useText();
  const { locale } = usePreferences();
  const { active, snapshot, refresh } = useWorkspace();
  const [adding, setAdding] = useState(false);
  const owner = active.role === 'owner';
  const none = snapshot.products.length === 0;
  const add = (
    <button className="primary" onClick={() => setAdding(true)}>
      <Icon name="plus" size={20} />
      {t.addProduct}
    </button>
  );
  const importer = owner && (
    <CatalogueImport
      workspace={active.id}
      locale={locale}
      onImported={async () => {
        await refresh();
      }}
    />
  );
  return (
    <Page title={t.catalogue} note={t.catalogueHelp} actions={owner && !none && !adding && add}>
      {adding && (
        <div className="panel item-new">
          <button
            className="icon-button"
            title={t.close}
            aria-label={t.close}
            onClick={() => setAdding(false)}
          >
            <Icon name="close" size={20} />
          </button>
          <ProductForm />
        </div>
      )}
      <StockList empty={!adding && <Empty icon="box" title={t.catalogueEmpty} action={owner && add} />}>
        {importer}
      </StockList>
    </Page>
  );
}
