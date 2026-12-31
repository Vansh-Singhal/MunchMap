import { ASTVisitor, FragmentDefinitionNode, GraphQLError, Kind, SelectionSetNode, ValidationContext } from "graphql";
import { queryLimits } from "../../utils/config";

interface QuerySize {
  depth: number;
  fields: number;
  operations: number;
}

const measureQuery = (root: SelectionSetNode, context: ValidationContext): QuerySize => {
  const fragments = new Map<string, QuerySize>();

  const measureFragment = (fragment: FragmentDefinitionNode): QuerySize => {
    const known = fragments.get(fragment.name.value);
    if (known) return known;
    fragments.set(fragment.name.value, { depth: 0, fields: 0, operations: 0 });
    const size = measure(fragment.selectionSet);
    fragments.set(fragment.name.value, size);
    return size;
  };

  const measure = ({ selections }: SelectionSetNode): QuerySize => {
    const total: QuerySize = { depth: 0, fields: 0, operations: 0 };
    for (const selection of selections) {
      let size: QuerySize = { depth: 0, fields: 0, operations: 0 };
      if (selection.kind === Kind.FIELD) {
        if (selection.name.value.startsWith("__")) continue;
        const nested = selection.selectionSet ? measure(selection.selectionSet) : size;
        size = { depth: nested.depth + 1, fields: nested.fields + 1, operations: 1 };
      } else if (selection.kind === Kind.INLINE_FRAGMENT) {
        size = measure(selection.selectionSet);
      } else {
        const fragment = context.getFragment(selection.name.value);
        if (fragment) size = measureFragment(fragment);
      }
      total.depth = Math.max(total.depth, size.depth);
      total.fields += size.fields;
      total.operations += size.operations;
    }
    return total;
  };

  return measure(root);
};

export const limitQuerySize = (context: ValidationContext): ASTVisitor => ({
  OperationDefinition: (operation) => {
    const { depth, fields, operations } = measureQuery(operation.selectionSet, context);
    const problem = depth > queryLimits.depth ? `Nest fields at most ${queryLimits.depth} levels deep`
      : operations > queryLimits.operations ? `Send at most ${queryLimits.operations} operations per request`
      : fields > queryLimits.fields ? `Request at most ${queryLimits.fields} fields` : undefined;
    if (problem) {
      context.reportError(new GraphQLError(problem, { nodes: operation, extensions: { code: "QUERY_TOO_LARGE" } }));
    }
  },
});
