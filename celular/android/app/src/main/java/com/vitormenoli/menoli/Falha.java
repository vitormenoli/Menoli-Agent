package com.vitormenoli.menoli;

/** O aplicativo entendeu o pedido e respondeu que não. O código é o que a página lê. */
final class Falha extends Exception {
    final String codigo;

    Falha(String codigo) {
        super(codigo);
        this.codigo = codigo;
    }
}
