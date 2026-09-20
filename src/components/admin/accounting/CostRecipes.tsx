'use client';
import type { ComponentProps } from 'react';
import RecipeIngredientCosts from './RecipeIngredientCosts';
import PackagingCosts from './PackagingCosts';

/** Keep the ingredient recipe editor unchanged; packaging is a separate cost layer. */
export default function CostRecipes(props: ComponentProps<typeof RecipeIngredientCosts>) {
  return <>
    <RecipeIngredientCosts {...props} />
    <PackagingCosts recipes={props.recipes} ingredients={props.ingredients} ingredientLinks={props.links} sources={props.sources} costsAvailable={props.costsAvailable} disabled={props.disabled} demo={false} />
  </>;
}
