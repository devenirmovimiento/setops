import { Pieza } from "../pieza";

export function CatalogoTabla() {
  return (
    <Pieza
      id="tabla"
      origen={
        <>
          Una <code>&lt;table&gt;</code> sin clase ya lleva el estilo: sin bordes verticales, cifras alineadas y el{" "}
          <code>&lt;caption&gt;</code> encima. Si puede ser ancha o larga, va dentro de{" "}
          <code>.tabla-desplazable</code> para que se desplace ella y no la página.
        </>
      }
    >
      <div className="tabla-desplazable" tabIndex={0} role="region" aria-label="Cosechas del cultivo, por oleada">
        <table>
          <caption>Cosechas del cultivo, por oleada</caption>
          <thead>
            <tr>
              <th scope="col">Oleada</th>
              <th scope="col">Fecha</th>
              <th scope="col">Peso</th>
              <th scope="col">Días desde el inicio</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">1.ª</th>
              <td>21 nov</td>
              <td>412 g</td>
              <td>24</td>
            </tr>
            <tr>
              <th scope="row">2.ª</th>
              <td>2 dic</td>
              <td>268 g</td>
              <td>35</td>
            </tr>
            <tr>
              <th scope="row">3.ª</th>
              <td>—</td>
              <td>—</td>
              <td>—</td>
            </tr>
          </tbody>
        </table>
      </div>
    </Pieza>
  );
}
